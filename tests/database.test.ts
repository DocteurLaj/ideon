import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
const alice = "11111111-1111-4111-8111-111111111111",
  bob = "22222222-2222-4222-8222-222222222222",
  carol = "44444444-4444-4444-8444-444444444444",
  project = "33333333-3333-4333-8333-333333333333";
let db: PGlite;
beforeEach(async () => {
  await db.exec(
    "reset role; truncate storage.objects, public.project_resources, public.projects, public.spaces cascade",
  );
  await asUser(
    alice,
    `insert into projects(id,name,description) values('${project}','Noma','Une idée à explorer')`,
  );
});
const emails: Record<string, string> = {
  [alice]: "alice@example.com",
  [bob]: "bob@example.com",
  [carol]: "carol@example.com",
};
async function asUser(user: string, query: string) {
  await db.exec(
    `set role authenticated; select set_config('request.jwt.claim.sub','${user}',false); select set_config('request.jwt.claims','{"sub":"${user}","email":"${emails[user] ?? ""}"}',false);`,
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
    `create role anon; create role authenticated; create schema auth; create schema storage; create table auth.users(id uuid primary key, email text); create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$; grant execute on function auth.jwt() to authenticated,anon; create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$; grant usage on schema auth,public,storage to authenticated,anon; grant execute on function auth.uid() to authenticated,anon; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]); create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text); alter table storage.objects enable row level security; grant select,insert,update,delete on storage.objects to authenticated; create function storage.foldername(text) returns text[] language sql immutable as $$select (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1]$$; insert into auth.users values('${alice}','alice@example.com'),('${bob}','bob@example.com'),('${carol}','carol@example.com');`,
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
  for (const file of [
    "20261205000200_public_ocean.sql",
    "20261206000100_company_picks.sql",
    "20261209000100_private_spaces.sql",
  ])
    await db.exec(
      await readFile(
        new URL(`../supabase/migrations/${file}`, import.meta.url),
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
describe("private spaces", () => {
  const space = "55555555-5555-4555-8555-555555555555";
  async function createSpace() {
    await asUser(
      alice,
      `insert into spaces(id,name) values('${space}','Atelier')`,
    );
  }
  async function invite(email: string, role: string, rights = "") {
    const cols = rights ? `,${rights}` : "";
    const vals = rights
      ? "," +
        rights
          .split(",")
          .map(() => "true")
          .join(",")
      : "";
    const r = await asUser(
      alice,
      `insert into space_invitations(space_id,email,role${cols}) values('${space}','${email}','${role}'${vals}) returning id`,
    );
    return r.rows[0].id as string;
  }
  async function join(
    user: string,
    email: string,
    role = "viewer",
    rights = "",
  ) {
    const id = await invite(email, role, rights);
    await asUser(user, `select accept_space_invitation('${id}')`);
  }
  async function spaceProject(user = alice, name = "Commun") {
    const r = await asUser(
      user,
      `insert into projects(name,description,space_id) values('${name}','Une idée commune','${space}') returning id`,
    );
    return r.rows[0].id as string;
  }

  it("keeps a space private to its members and makes the creator owner", async () => {
    await createSpace();
    expect(
      (await asUser(alice, "select role, can_manage from space_members")).rows,
    ).toEqual([{ role: "owner", can_manage: true }]);
    expect((await asUser(bob, "select * from spaces")).rows).toEqual([]);
    await spaceProject();
    expect(
      (await asUser(bob, `select * from projects where space_id='${space}'`))
        .rows,
    ).toEqual([]);
    await expect(
      asUser(
        bob,
        `insert into space_members(space_id,user_id,role) values('${space}','${bob}','admin')`,
      ),
    ).rejects.toThrow();
    await expect(
      asUser(
        bob,
        `insert into projects(name,description,space_id) values('Intrus','x','${space}')`,
      ),
    ).rejects.toThrow();
    expect(
      (
        await asUser(
          bob,
          `update spaces set name='Volé' where id='${space}' returning id`,
        )
      ).rows,
    ).toEqual([]);
  });

  it("accepts an invitation only for the invited address", async () => {
    await createSpace();
    const id = await invite("bob@example.com", "viewer");
    expect(
      (await asUser(bob, "select space_name from my_space_invitations()")).rows,
    ).toEqual([{ space_name: "Atelier" }]);
    expect(
      (await asUser(carol, "select * from my_space_invitations()")).rows,
    ).toEqual([]);
    await expect(
      asUser(carol, `select accept_space_invitation('${id}')`),
    ).rejects.toThrow();
    await asUser(bob, `select accept_space_invitation('${id}')`);
    expect((await asUser(bob, "select name from spaces")).rows).toEqual([
      { name: "Atelier" },
    ]);
    expect(
      (await asUser(alice, "select * from space_invitations")).rows,
    ).toEqual([]);
    const members = (
      await asUser(bob, `select email, role from space_member_list('${space}')`)
    ).rows;
    expect(members).toEqual([
      { email: "alice@example.com", role: "owner" },
      { email: "bob@example.com", role: "viewer" },
    ]);
    expect(
      (await asUser(carol, `select * from space_member_list('${space}')`)).rows,
    ).toEqual([]);
  });

  it("applies each member right to space projects", async () => {
    await createSpace();
    const shared = await spaceProject();
    await join(bob, "bob@example.com", "viewer");
    expect(
      (await asUser(bob, `select name from projects where id='${shared}'`))
        .rows,
    ).toEqual([{ name: "Commun" }]);
    await expect(spaceProject(bob, "Lecteur")).rejects.toThrow();
    await expect(
      asUser(bob, `update projects set name='Changé' where id='${shared}'`),
    ).rejects.toThrow();
    await expect(
      asUser(bob, `update projects set retained=true where id='${shared}'`),
    ).rejects.toThrow();
    await expect(
      asUser(bob, `update projects set is_public=true where id='${shared}'`),
    ).rejects.toThrow();
    await expect(
      asUser(
        bob,
        `insert into project_resources(project_id,title,kind,url) values('${shared}','Lien','link','https://example.com')`,
      ),
    ).rejects.toThrow();

    await asUser(
      alice,
      `update space_members set role='contributor', can_add=true, can_retain=true where user_id='${bob}'`,
    );
    const own = await spaceProject(bob, "Proposition");
    await asUser(bob, `update projects set tagline='à moi' where id='${own}'`);
    await asUser(
      bob,
      `insert into project_resources(project_id,title,kind,url) values('${own}','Lien','link','https://example.com')`,
    );
    expect(
      (
        await asUser(
          alice,
          `select owner_id, created_by from project_resources where project_id='${own}'`,
        )
      ).rows,
    ).toEqual([{ owner_id: bob, created_by: bob }]);
    await expect(
      asUser(bob, `update projects set name='Changé' where id='${shared}'`),
    ).rejects.toThrow();
    await asUser(bob, `update projects set retained=true where id='${shared}'`);
    expect(
      (
        await asUser(
          alice,
          `select retained from projects where id='${shared}'`,
        )
      ).rows,
    ).toEqual([{ retained: true }]);
    await expect(
      asUser(bob, `update projects set is_public=true where id='${shared}'`),
    ).rejects.toThrow();

    await asUser(
      alice,
      `update space_members set can_edit=true, can_publish=true where user_id='${bob}'`,
    );
    await asUser(
      bob,
      `update projects set name='Changé', is_public=true where id='${shared}'`,
    );
    expect(
      (await asAnonymous(`select name from ocean_projects(p_id=>'${shared}')`))
        .rows,
    ).toEqual([{ name: "Changé" }]);
    expect((await asUser(carol, "select * from projects")).rows).toEqual([]);
  });

  it("lets only managers change members, and never the owner", async () => {
    await createSpace();
    await join(bob, "bob@example.com", "editor", "can_add,can_edit");
    await join(carol, "carol@example.com", "viewer");
    expect(
      (
        await asUser(
          bob,
          `update space_members set can_manage=true where user_id='${bob}' returning user_id`,
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await asUser(
          bob,
          `delete from space_members where user_id='${carol}' returning user_id`,
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await asUser(
          alice,
          `update space_members set can_manage=false where user_id='${alice}' returning user_id`,
        )
      ).rows,
    ).toEqual([]);
    await expect(
      asUser(alice, `update spaces set owner_id='${bob}' where id='${space}'`),
    ).rejects.toThrow();
    await asUser(
      alice,
      `update space_members set role='admin', can_manage=true where user_id='${bob}'`,
    );
    await asUser(bob, `update spaces set name='Atelier 2' where id='${space}'`);
    await asUser(bob, `delete from space_members where user_id='${carol}'`);
    expect((await asUser(carol, "select * from spaces")).rows).toEqual([]);
    expect(
      (await asUser(bob, `delete from spaces where id='${space}' returning id`))
        .rows,
    ).toEqual([]);
    await asUser(bob, `delete from space_members where user_id='${bob}'`);
    expect((await asUser(bob, "select * from spaces")).rows).toEqual([]);
  });

  it("moves a project into a space only by its author", async () => {
    await createSpace();
    await join(
      bob,
      "bob@example.com",
      "admin",
      "can_add,can_edit,can_retain,can_pick,can_publish,can_manage",
    );
    await asUser(
      alice,
      `update projects set retained=true where id='${project}'`,
    );
    await asUser(
      alice,
      `update projects set space_id='${space}' where id='${project}'`,
    );
    expect(
      (await asUser(bob, `select retained from projects where id='${project}'`))
        .rows,
    ).toEqual([{ retained: false }]);
    await expect(
      asUser(bob, `update projects set space_id=null where id='${project}'`),
    ).rejects.toThrow();
    await asUser(
      alice,
      `update projects set space_id=null where id='${project}'`,
    );
    expect((await asUser(bob, `select * from projects`)).rows).toEqual([]);
  });

  it("shares space files with members only", async () => {
    await createSpace();
    const shared = await spaceProject();
    await join(bob, "bob@example.com", "editor", "can_add,can_edit");
    await asUser(
      alice,
      `insert into storage.objects(bucket_id,name) values('project-assets','${alice}/${shared}/doc.pdf'),('project-assets','spaces/${space}/logo.png')`,
    );
    expect(
      (await asUser(bob, "select name from storage.objects order by name"))
        .rows,
    ).toHaveLength(2);
    expect((await asUser(carol, "select * from storage.objects")).rows).toEqual(
      [],
    );
    await asUser(
      bob,
      `insert into storage.objects(bucket_id,name) values('project-assets','${alice}/${shared}/inline/photo.png')`,
    );
    await expect(
      asUser(
        bob,
        `insert into storage.objects(bucket_id,name) values('project-assets','spaces/${space}/evil.png')`,
      ),
    ).rejects.toThrow();
    await expect(
      asUser(
        carol,
        `insert into storage.objects(bucket_id,name) values('project-assets','${alice}/${shared}/inline/evil.png')`,
      ),
    ).rejects.toThrow();
    expect((await asAnonymous("select * from storage.objects")).rows).toEqual(
      [],
    );
    await asUser(
      alice,
      `update projects set is_public=true where id='${shared}'`,
    );
    expect(
      (await asAnonymous("select name from storage.objects")).rows,
    ).toEqual([{ name: `${alice}/${shared}/inline/photo.png` }]);
  });

  it("picks public ocean projects into a space and drops them when withdrawn", async () => {
    await createSpace();
    await join(
      bob,
      "bob@example.com",
      "contributor",
      "can_add,can_retain,can_pick",
    );
    const carolProject = (
      await asUser(
        carol,
        "insert into projects(name,description) values('Phare','Une idée de Carol') returning id",
      )
    ).rows[0].id as string;
    await expect(
      asUser(
        bob,
        `insert into space_picks(space_id,project_id) values('${space}','${carolProject}')`,
      ),
    ).rejects.toThrow();
    await asUser(
      carol,
      `update projects set is_public=true where id='${carolProject}'`,
    );
    await asUser(
      bob,
      `insert into space_picks(space_id,project_id) values('${space}','${carolProject}')`,
    );
    expect(
      (
        await asUser(
          alice,
          `select name from space_picked_projects('${space}')`,
        )
      ).rows,
    ).toEqual([{ name: "Phare" }]);
    expect(
      (await asUser(carol, `select * from space_picked_projects('${space}')`))
        .rows,
    ).toEqual([]);
    expect((await asUser(carol, "select * from space_picks")).rows).toEqual([]);
    await expect(
      asUser(
        carol,
        `insert into space_picks(space_id,project_id) values('${space}','${carolProject}')`,
      ),
    ).rejects.toThrow();
    await asUser(
      carol,
      `update projects set is_public=false where id='${carolProject}'`,
    );
    expect((await asUser(alice, "select * from space_picks")).rows).toEqual([]);
  });
});
