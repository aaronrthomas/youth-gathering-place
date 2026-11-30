-- Run in Supabase Dashboard -> SQL Editor
-- Enforces deny-by-default RLS on Storage objects in the 'gallery' bucket.

-- Ensure bucket enforces allowed MIME types and 4 MB limit at storage engine level
UPDATE storage.buckets
SET
  public = true,
  file_size_limit = 4194304,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id = 'gallery';

-- Drop any permissive starter policies
DROP POLICY IF EXISTS "Public Access" ON storage.objects;
DROP POLICY IF EXISTS "Allow public uploads" ON storage.objects;
DROP POLICY IF EXISTS "Allow public deletes" ON storage.objects;
DROP POLICY IF EXISTS "gallery_public_read" ON storage.objects;
DROP POLICY IF EXISTS "gallery_auth_insert" ON storage.objects;
DROP POLICY IF EXISTS "gallery_auth_delete" ON storage.objects;

-- 1. Public READ-ONLY access to gallery images
CREATE POLICY "gallery_public_read"
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'gallery');

-- 2. Restrict INSERT / UPDATE / DELETE to authenticated admin users (or service_role via backend)
--    If using custom server-side password auth without Supabase Auth users, leave client INSERT/DELETE
--    blocked and perform uploads through a server function using SUPABASE_SERVICE_ROLE_KEY.
CREATE POLICY "gallery_auth_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'gallery'
    AND (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

CREATE POLICY "gallery_auth_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'gallery'
    AND (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );
