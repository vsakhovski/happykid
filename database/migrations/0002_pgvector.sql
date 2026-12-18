CREATE EXTENSION IF NOT EXISTS vector;
-- Exercise the operator in this database before recording the migration.
SELECT '[1,0]'::vector <=> '[1,0]'::vector;
