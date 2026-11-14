ALTER TABLE community_nominations
ADD COLUMN nominee_region VARCHAR(100) NULL AFTER nominee_name,
ADD COLUMN contact_person VARCHAR(100) NULL AFTER nominee_town;
