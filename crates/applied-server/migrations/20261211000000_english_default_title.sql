-- The interface in English: a board never named takes the English default title, as a board the
-- server creates now does (DEFAULT_TITLE, crates/applied-contracts/src/title.rs). A board named by
-- its user (title_rev above 0) keeps its title. The column's own default stays French: the server
-- always writes the title when it creates the board row, so that default is never read.
UPDATE board SET title = 'Untitled board' WHERE title = 'Tableau sans titre' AND title_rev = 0;
