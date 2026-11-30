/* A deliberately tiny JSON reader: flat field lookup by key, which is all
 * the v1 protocol's command messages need (they are flat by design).
 * It finds "key" followed by ':' anywhere in the object text; nested
 * objects with duplicate key names are out of scope by protocol design. */
#ifndef SG_JSON_H
#define SG_JSON_H
#include <stddef.h>

/* Copy a string field into out. Returns 1 if found. Handles \" and \\ escapes. */
int sg_json_string(const char *json, const char *key, char *out, size_t out_size);
/* Read an integer field. Returns 1 if found. */
int sg_json_long(const char *json, const char *key, long *out);
/* Read a boolean field. Returns 1 if found. */
int sg_json_bool(const char *json, const char *key, int *out);
/* Read a double field (map coordinates). Returns 1 if found. */
int sg_json_double(const char *json, const char *key, double *out);
/* Append a JSON-escaped string (without quotes) — used by the state writer. */
void sg_json_escape(const char *in, char *out, size_t out_size);

#endif
