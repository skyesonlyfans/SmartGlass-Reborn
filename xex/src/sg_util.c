#include "sg_util.h"
#include "sg_sha1.h"
#include <ctype.h>
#include <string.h>

static const char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

void sg_base64_encode(const void *in, size_t in_len, char *out)
{
    const unsigned char *p = (const unsigned char *)in;
    char *o = out;
    while (in_len >= 3) {
        *o++ = B64[p[0] >> 2];
        *o++ = B64[((p[0] & 3) << 4) | (p[1] >> 4)];
        *o++ = B64[((p[1] & 15) << 2) | (p[2] >> 6)];
        *o++ = B64[p[2] & 63];
        p += 3; in_len -= 3;
    }
    if (in_len == 1) {
        *o++ = B64[p[0] >> 2]; *o++ = B64[(p[0] & 3) << 4]; *o++ = '='; *o++ = '=';
    } else if (in_len == 2) {
        *o++ = B64[p[0] >> 2]; *o++ = B64[((p[0] & 3) << 4) | (p[1] >> 4)];
        *o++ = B64[(p[1] & 15) << 2]; *o++ = '=';
    }
    *o = 0;
}

void sg_ws_accept_key(const char *client_key, char out[29])
{
    static const char GUID[] = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    SgSha1 ctx; uint8_t digest[20];
    sg_sha1_init(&ctx);
    sg_sha1_update(&ctx, client_key, strlen(client_key));
    sg_sha1_update(&ctx, GUID, strlen(GUID));
    sg_sha1_final(&ctx, digest);
    sg_base64_encode(digest, 20, out);
}

int sg_ct_equal(const char *a, const char *b)
{
    size_t la = strlen(a), lb = strlen(b);
    unsigned diff = (unsigned)(la ^ lb);
    size_t n = la > lb ? la : lb;
    for (size_t i = 0; i < n; i++) {
        unsigned ca = i < la ? (unsigned char)a[i] : 0;
        unsigned cb = i < lb ? (unsigned char)b[i] : 0;
        diff |= ca ^ cb;
    }
    return diff == 0;
}

static int hexval(char c)
{
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

int sg_query_param(const char *path, const char *name, char *out, size_t out_size)
{
    const char *q = strchr(path, '?');
    if (!q) return 0;
    q++;
    size_t name_len = strlen(name);
    while (*q) {
        if (strncmp(q, name, name_len) == 0 && q[name_len] == '=') {
            const char *v = q + name_len + 1;
            size_t o = 0;
            while (*v && *v != '&' && o + 1 < out_size) {
                if (*v == '%' && hexval(v[1]) >= 0 && hexval(v[2]) >= 0) {
                    out[o++] = (char)(hexval(v[1]) * 16 + hexval(v[2])); v += 3;
                } else if (*v == '+') { out[o++] = ' '; v++; }
                else out[o++] = *v++;
            }
            out[o] = 0;
            return 1;
        }
        while (*q && *q != '&') q++;
        if (*q == '&') q++;
    }
    return 0;
}

int sg_header_value(const char *headers, const char *name, char *out, size_t out_size)
{
    size_t name_len = strlen(name);
    const char *p = headers;
    while (*p) {
        const char *line_end = strstr(p, "\r\n");
        size_t line_len = line_end ? (size_t)(line_end - p) : strlen(p);
        if (line_len > name_len && p[name_len] == ':') {
            int match = 1;
            for (size_t i = 0; i < name_len; i++)
                if (tolower((unsigned char)p[i]) != tolower((unsigned char)name[i])) { match = 0; break; }
            if (match) {
                const char *v = p + name_len + 1;
                while (*v == ' ' || *v == '\t') v++;
                size_t max = (size_t)(p + line_len - v);
                if (max >= out_size) max = out_size - 1;
                memcpy(out, v, max); out[max] = 0;
                return 1;
            }
        }
        if (!line_end) break;
        p = line_end + 2;
    }
    return 0;
}
