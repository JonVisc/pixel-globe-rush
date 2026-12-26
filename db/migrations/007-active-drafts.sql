CREATE INDEX pixel_drafts_recent ON pixel_drafts (updated_at DESC, owner_id)
  WHERE pixels <> '[]'::jsonb;
