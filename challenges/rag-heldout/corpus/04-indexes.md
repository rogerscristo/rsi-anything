# AuroraDB Indexes

AuroraDB supports several index families tuned for transactional lookups, range scans, JSON documents, and high-dimensional embeddings. Choosing the right index structure reduces tail latency and write amplification.

## B-Tree and Covering Indexes

Standard primary keys and range predicates use adaptive B-Tree indexes with `16 KB` leaf pages. Queries that need only a few projection columns can declare `INCLUDE (status, updated_at)` to create covering indexes that satisfy reads purely from the index leaf without heap fetches.

## Inverted and Vector Indexes

Full-text fields use GIN-style inverted indexes (`USING inverted`), which maintain postings lists compressed with delta-varint encoding. Vector similarity queries support HNSW indexes with default parameters `m = 16` and `ef_construction = 128`. Recall vs latency at query time is controlled by `SET aurora.hnsw_ef_search = 64`.

## Online Index Creation

Building indexes in production should use `CREATE INDEX CONCURRENTLY` to avoid exclusive write locks. Concurrent builds scan the table in two passes and default to `index_build_memory_mb = 512` per worker thread. Unfinished invalid indexes after a crash are flagged in `sys.index_health` and dropped via `REINDEX`.
