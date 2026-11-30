#ifndef SG_HTTP_H
#define SG_HTTP_H
/* Run the HTTP/WebSocket server forever (blocking accept loop).
 * Call from its own thread; the render/input loop stays on main. */
void sg_http_run(int port);
#endif
