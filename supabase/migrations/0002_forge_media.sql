-- Forge course files are private. Only the gated Next route issues short-lived links.
insert into storage.buckets (id, name, public, allowed_mime_types)
values ('arcanum-forge-media', 'arcanum-forge-media', false, array['audio/mp4','video/mp4'])
on conflict (id) do nothing;
