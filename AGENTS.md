# Ideon

- The Figma mockup is complete. The current deliverable is the working Ideon web application with a Supabase database, authenticated API and private file storage, explicitly requested by the user.
- Application source lives in this repository. Use React + TypeScript + Vite and Supabase. Never expose service-role credentials in frontend code. Apply owner-based RLS to every application table and private storage bucket.
- Use FigAgent as requested by the user. Its global executable is `C:\Users\lajay\.codex\tools\figagent\figagent.exe`, registered as `mcp_servers.figagent`, on `127.0.0.1:1994`.
- Read the FigAgent handbook at `C:\Users\lajay\.codex\tools\figagent\agent-handbook.md`, discover its live tools, call `list_files`, and inspect the existing Ideon file before editing.
- Do not mistake the old Figma Bridge connector for FigAgent. It is disabled to avoid a port conflict. An empty file list from that old connector says nothing about FigAgent.
- Use Claude's design skill: `C:\Users\lajay\.claude\plugins\marketplaces\claude-plugins-official\plugins\frontend-design\skills\frontend-design\SKILL.md`.
- Visual direction: light and creative, deep blue and turquoise, subtly evoking an ocean of ideas. French UI.
- Required screens: all projects; retained projects; project details with name, description, image/logo, documents and links; add a project.
- Retaining a project keeps it in the main collection and adds it to the retained view. Allow deselection.
- Use semantic editable layers, Auto Layout and reusable components. Verify screenshots before reporting a completed design.
- Current setup work and the direct MCP client are in `C:\allprojects\Ideon\tools`. Do not claim mockup completion merely because the server setup passes.
