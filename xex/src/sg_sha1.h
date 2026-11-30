/* SHA-1 (FIPS 180-1) — small self-contained implementation for the
 * WebSocket handshake. Verified against FIPS test vectors in host tests. */
#ifndef SG_SHA1_H
#define SG_SHA1_H
#include <stddef.h>
#include <stdint.h>

typedef struct {
    uint32_t h[5];
    uint64_t total;
    uint8_t block[64];
    size_t block_len;
} SgSha1;

void sg_sha1_init(SgSha1 *ctx);
void sg_sha1_update(SgSha1 *ctx, const void *data, size_t len);
void sg_sha1_final(SgSha1 *ctx, uint8_t out[20]);
void sg_sha1(const void *data, size_t len, uint8_t out[20]);

#endif
