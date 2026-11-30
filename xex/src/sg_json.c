#include "sg_json.h"
#include <stdlib.h>
#include <string.h>

static const char *find_value(const char *json, const char *key)
{
    size_t key_len = strlen(key);
    const char *p = json;
    while ((p = strchr(p, '"')) != NULL) {
        if (strncmp(p + 1, key, key_len) == 0 && p[1 + key_len] == '"') {
            const char *colon = strchr(p + 1 + key_len, ':');
            if (!colon) return NULL;
            const char *v = colon + 1;
            while (*v == ' ' || *v == '\t' || *v == '\n' || *v == '\r') v++;
            return v;
        }
        p++;
    }
    return NULL;
}

int sg_json_string(const char *json, const char *key, char *out, size_t out_size)
{
    const char *v = find_value(json, key);
    if (!v || *v != '"') return 0;
    v++;
    size_t o = 0;
    while (*v && *v != '"' && o + 1 < out_size) {
        if (*v == '\\' && v[1]) { v++; }
        out[o++] = *v++;
    }
    out[o] = 0;
    return 1;
}

int sg_json_long(const char *json, const char *key, long *out)
{
    const char *v = find_value(json, key);
    if (!v) return 0;
    char *end = NULL;
    long val = strtol(v, &end, 10);
    if (end == v) return 0;
    *out = val;
    return 1;
}

int sg_json_double(const char *json, const char *key, double *out)
{
    const char *v = find_value(json, key);
    if (!v) return 0;
    char *end = NULL;
    double val = strtod(v, &end);
    if (end == v) return 0;
    *out = val;
    return 1;
}

int sg_json_bool(const char *json, const char *key, int *out)
{
    const char *v = find_value(json, key);
    if (!v) return 0;
    if (strncmp(v, "true", 4) == 0) { *out = 1; return 1; }
    if (strncmp(v, "false", 5) == 0) { *out = 0; return 1; }
    return 0;
}

void sg_json_escape(const char *in, char *out, size_t out_size)
{
    size_t o = 0;
    for (const char *p = in; *p && o + 2 < out_size; p++) {
        if (*p == '"' || *p == '\\') { out[o++] = '\\'; out[o++] = *p; }
        else if ((unsigned char)*p < 0x20) { out[o++] = ' '; }
        else out[o++] = *p;
    }
    out[o] = 0;
}
