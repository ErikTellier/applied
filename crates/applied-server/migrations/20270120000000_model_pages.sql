-- One database model on several pages (docs/specs/database-model-pages.md): the counter the keys
-- of the models' objects are taken from (a definition's `"key"`, shared by its copies on the
-- model's pages). A view is a Database page whose settings name its main page (`model`): no
-- column changes.
INSERT OR IGNORE INTO meta (key, value) VALUES ('model_key', 0);
