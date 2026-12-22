-- How a result known exactly is shown (docs/specs/plots-and-algebra.md, item 26): 0 as both, "2√2 ≈ 2.828", 1 as its
-- exact form alone, 2 as its number alone. It says nothing for a result that is only a number.
ALTER TABLE variable ADD COLUMN form INTEGER NOT NULL DEFAULT 0 CHECK (form BETWEEN 0 AND 2);
