CREATE TABLE pixel_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners(id),
  statement text NOT NULL CHECK (char_length(statement) <= 280),
  website_url text NOT NULL CHECK (char_length(website_url) <= 500),
  CHECK (statement <> '' OR website_url <> ''),
  UNIQUE (owner_id, statement, website_url)
);

ALTER TABLE pixel_claims ADD COLUMN content_id uuid REFERENCES pixel_content(id);
