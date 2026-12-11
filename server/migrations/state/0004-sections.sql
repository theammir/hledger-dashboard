-- Dashboard sections, each with its own 12-column grid (ADR 0019). A widget's
-- grid is inside its section. `position` orders the sections on the page; a move
-- writes a value between its new neighbours, so it is a DOUBLE.
CREATE TABLE section (
  id UUID PRIMARY KEY,
  title VARCHAR NOT NULL,
  position DOUBLE NOT NULL,
  collapsed BOOLEAN NOT NULL,
  version INTEGER NOT NULL,
  updated_at TIMESTAMP NOT NULL
);

ALTER TABLE widget ADD COLUMN section_id UUID;

-- A dashboard from before sections keeps its layout: every widget goes into one
-- section, at the same place. A new database has no widgets yet; the presets
-- bring their own sections.
INSERT INTO section
SELECT uuidv7(), 'Dashboard', 1, false, 1, now()::TIMESTAMP
WHERE EXISTS (SELECT 1 FROM widget);

UPDATE widget SET section_id = (SELECT id FROM section LIMIT 1);
