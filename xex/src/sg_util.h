#ifndef SG_UTIL_H
#define SG_UTIL_H
#include <stddef.h>

/* Base64 encode (no line breaks). out must hold 4*((in_len+2)/3)+1 bytes. */
void sg_base64_encode(const void *in, size_t in_len, char *out);
/* WebSocket accept key for a Sec-WebSocket-Key value (RFC 6455 §4.2.2).
 * out must hold 29 bytes. */
void sg_ws_accept_key(const char *client_key, char out[29]);
/* Constant-time equality for token comparison. Returns 1 if equal. */
int sg_ct_equal(const char *a, const char *b);
/* Extract a query parameter (?name=value&) from a path, URL-decoded into out. */
int sg_query_param(const char *path, const char *name, char *out, size_t out_size);
/* Case-insensitive header lookup in a raw HTTP header block; value copied out. */
int sg_header_value(const char *headers, const char *name, char *out, size_t out_size);

#endif
