# AuroraDB Storage Compression

AuroraDB compresses cold data blocks, WAL archives, and network replication streams to cut object storage bills and reduce cross-zone egress costs without sacrificing OLTP tail latency.

## Page and Columnar Codecs

Active row-store pages use `lz4` compression (`row_compression = "lz4"`), delivering fast decompression overhead under `2%` CPU. Historical columnar partitions default to `zstd` level `3` (`cold_compression_level = 3`), typically shrinking time-series telemetry tables by `4.8x` on disk.

## Dictionary Training

When a table segment grows beyond `64 MB`, the background compactor trains a per-table `128 KB` Zstd dictionary sampled from representative rows. Dictionaries significantly improve compression ratio on JSON payloads and repetitive event envelopes.

## Wire Protocol Compression

Client drivers running over high-latency links can enable `compress=zstd` in the connection URI. Network frames smaller than `4096` bytes bypass compression automatically to avoid wasting CPU cycles on tiny point queries.
