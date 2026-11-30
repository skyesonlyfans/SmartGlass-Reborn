/* Minimal RFC 6455 WebSocket framing for the companion sync channel. */
#ifndef SG_WS_H
#define SG_WS_H
#include <stddef.h>

/* Read one complete client message (text or binary) from fd, handling
 * masking, fragmentation, ping→pong and close. Returns message length,
 * 0 on close, -1 on error. buf NUL-terminated on success. */
long sg_ws_recv(int fd, char *buf, size_t buf_size);
/* Send one text frame. Returns 1 on success. */
int sg_ws_send_text(int fd, const char *text, size_t len);
/* Send a pong for a ping payload. */
int sg_ws_send_pong(int fd, const char *payload, size_t len);

#endif
