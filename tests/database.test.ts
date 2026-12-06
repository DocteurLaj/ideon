import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
const alice = "11111111-1111-4111-8111-111111111111",
  bob = "22222222-2222-4222-8222-222222222222",
  project = "33333333-3333-4333-8333-333333333333";
let db: PGlite;
beforeEach(async () => {
  await db.exec(
    "reset role; truncate storage.objects, public.project_resources, public.projects",
  );
  await asUser(
    alice,
    `insert into projects(id,name,description) values('${project}','Noma','Une idée à explorer')`,
  );
});
async function asUser(user: string, query: string) {
  await db.exec(
    `set role authenticated; select set_config('request.jwt.claim.sub','${user}',false);`,
  );
  try {
    return await db.query<Record<string, unknown>>(query);
  } finally {
    await db.exec("reset role;");
  }
}
beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    `create role anon; create role authenticated; create schema auth; create schema storage; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$; grant usage on schema auth,public,storage to authenticated,anon; grant execute on function auth.uid() to authenticated,anon; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]); create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text); alter table storage.objects enable row level security; grant select,insert,update,delete on storage.objects to authenticated; create function storage.foldername(text) returns text[] language sql immutable as $$select (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1]$$; insert into auth.users values('${alice}'),('${bob}');`,
  );
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261205000100_create_ideon.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await asUser(
    alice,
    `insert into public.projects(id,name,description) values('${project}','Noma','Une idée à explorer')`,
  );
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261205000200_public_ocean.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.exec("grant select on storage.objects to anon");
}, 30000);
afterAll(async () => {
  await db?.close();
});

async function asAnonymous(query: string) {
  await db.exec("set role anon");
  try {
    return await db.query<Record<string, unknown>>(query);
  } finally {
    await db.exec("reset role");
  }
}
describe("public ocean access", () => {
  it("publishes only on owner request, shares attached resources, and revokes public reads when withdrawn", async () => {
    expect(
      (await asAnonymous("select * from ocean_projects()")).rows,
    ).toHaveLength(0);
    expect(
      (await asAnonymous(`select * from ocean_resources('${project}')`)).rows,
    ).toHaveLength(0);
    expect(
      (
        await asUser(
          bob,
          `update projects set is_public=true where id='${project}' returning id`,
        )
      ).rows,
    ).toHaveLength(0);
    await asUser(
      alice,
      `update projects set name='École 100%',is_public=true,logo_path='${alice}/${project}/logo.png' where id='${project}'`,
    );
    await asUser(
      alice,
      `insert into project_resources(project_id,title,kind,storage_path,mime_type,size_bytes) values('${project}','Brief','document','${alice}/${project}/doc.pdf','application/pdf',20)`,
    );
    await asUser(
      alice,
      `insert into storage.objects(bucket_id,name) values('project-assets','${alice}/${project}/logo.png'),('project-assets','${alice}/${project}/doc.pdf'),('project-assets','${alice}/${project}/unattached.pdf')`,
    );
    const rows = (
      await asAnonymous("select * from ocean_projects('ecole 100%')")
    ).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).not.toHaveProperty("owner_id");
    expect(rows[0]).not.toHaveProperty("retained");
    expect(
      (await asAnonymous("select * from ocean_projects('no match')")).rows,
    ).toHaveLength(0);
    expect(
      (await asAnonymous("select * from ocean_projects('', 'Culture')")).rows,
    ).toHaveLength(0);
    expect(
      (await asAnonymous(`select * from ocean_projects(p_id=>'${project}')`))
        .rows,
    ).toHaveLength(1);
    expect(
      (await asAnonymous(`select * from ocean_resources('${project}')`)).rows,
    ).toHaveLength(1);
    expect(
      (await asAnonymous("select name from storage.objects order by name"))
        .rows,
    ).toEqual([
      { name: `${alice}/${project}/doc.pdf` },
      { name: `${alice}/${project}/logo.png` },
    ]);
    expect(
      (
        await asUser(
          bob,
          `update projects set description='hijacked' where id='${project}' returning id`,
        )
      ).rows,
    ).toHaveLength(0);
    await expect(asAnonymous("select * from projects")).rejects.toThrow();
    await expect(
      asAnonymous("select * from project_resources"),
    ).rejects.toThrow();
    await asUser(
      alice,
      `update projects set is_public=false where id='${project}'`,
    );
    expect(
      (await asAnonymous("select * from ocean_projects()")).rows,
    ).toHaveLength(0);
    expect(
      (await asAnonymous(`select * from ocean_resources('${project}')`)).rows,
    ).toHaveLength(0);
    expect(
      (await asAnonymous("select name from storage.objects")).rows,
    ).toHaveLength(0);
    expect((await asUser(alice, "select * from projects")).rows).toHaveLength(
      1,
    );
  });
  it("caps public pages and keeps pagination stable", async () => {
    await asUser(
      alice,
      "insert into projects(name,description,is_public) select 'Public '||n,'Public idea',true from generate_series(1,27) n",
    );
    const first = (await asAnonymous("select id from ocean_projects()")).rows;
    const second = (
      await asAnonymous("select id from ocean_projects(p_offset=>25)")
    ).rows;
    expect(first).toHaveLength(25);
    expect(second).toHaveLength(2);
    expect(new Set([...first, ...second].map((r) => r.id)).size).toBe(27);
  });
});
describe("database access boundaries", () => {
  it("allows the owner to read and retain a project", async () => {
    await asUser(
      alice,
      `update projects set retained=true where id='${project}'`,
    );
    const r = await asUser(alice, `select retained from projects`);
    expect(r.rows).toEqual([{ retained: true }]);
  });
  it("hides another user’s projects and blocks updates", async () => {
    expect((await asUser(bob, "select * from projects")).rows).toEqual([]);
    expect(
      (await asUser(bob, `update projects set name='stolen' returning id`))
        .rows,
    ).toEqual([]);
  });
  it("rejects forged ownership on insert and update", async () => {
    await expect(
      asUser(
        bob,
        `insert into projects(owner_id,name,description) values('${alice}','fake','fake')`,
      ),
    ).rejects.toThrow();
    await expect(
      asUser(alice, `update projects set owner_id='${bob}'`),
    ).rejects.toThrow();
  });
  it("prevents attaching a resource to someone else’s project", async () => {
    await expect(
      asUser(
        bob,
        `insert into project_resources(project_id,title,kind,url) values('${project}','A link','link','https://example.com')`,
      ),
    ).rejects.toThrow();
  });
  it("allows an owner link and rejects active URLs", async () => {
    await asUser(
      alice,
      `insert into project_resources(project_id,title,kind,url) values('${project}','Reference','link','https://example.com')`,
    );
    await expect(
      asUser(
        alice,
        `insert into project_resources(project_id,title,kind,url) values('${project}','Bad','link','javascript:alert(1)')`,
      ),
    ).rejects.toThrow();
  });
  it("requires document metadata rather than accepting NULL through SQL checks", async () => {
    await expect(
      asUser(
        alice,
        `insert into project_resources(project_id,title,kind,storage_path,size_bytes) values('${project}','Bad','document','${alice}/${project}/doc.pdf',10)`,
      ),
    ).rejects.toThrow();
  });
  it("permits owned uploads but rejects cross-account storage and listing", async () => {
    await asUser(
      alice,
      `insert into storage.objects(bucket_id,name) values('project-assets','${alice}/${project}/doc.pdf')`,
    );
    expect(
      (await asUser(bob, `select * from storage.objects`)).rows,
    ).toHaveLength(0);
    await expect(
      asUser(
        bob,
        `insert into storage.objects(bucket_id,name) values('project-assets','${alice}/${project}/evil.pdf')`,
      ),
    ).rejects.toThrow();
  });
  it("does not give unauthenticated users table access", async () => {
    await db.exec("set role anon");
    try {
      await expect(db.query("select * from projects")).rejects.toThrow();
    } finally {
      await db.exec("reset role");
    }
  });
});
