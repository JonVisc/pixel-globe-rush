CREATE TABLE owners (
  id uuid PRIMARY KEY,
  public_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  auth_subject text UNIQUE
);

INSERT INTO owners (id) SELECT owner_id FROM pixel_drafts;

ALTER TABLE pixel_drafts
  ADD CONSTRAINT pixel_drafts_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES owners(id);

ALTER TABLE pixel_drawings
  DROP CONSTRAINT pixel_drawings_owner_id_fkey,
  ADD CONSTRAINT pixel_drawings_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES owners(id);
