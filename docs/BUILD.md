# Building the XEX

Toolchain: the open **xsdk** GCC cross toolchain (`powerpc-xsdk-elf-gcc`) — the
same one this repo's sibling 360 projects use. No Microsoft XDK is required.

## Prerequisites

- `~/xsdk-gcc` — the xsdk toolchain install (`powerpc-xsdk-elf-*` binaries).
- An xsdk SDK tree with `build/libxsdk.a` already built (its `Makefile`), giving
  `cmake/xsdk.cmake`, headers, `src/xsdk.ld`, and `tools/elf2xex.py`.
  Point `XSDK_ROOT` at it (default below assumes the SDK lives beside this repo's
  usual location; override it).

## Build

```sh
cd xex
cmake -S . -B build -G "Unix Makefiles" \
  -DCMAKE_TOOLCHAIN_FILE=$XSDK_ROOT/cmake/xsdk.cmake
cmake --build build
# → build/smartglass-reborn.xex   (title id 0x53475242, "SmartGlass Reborn")
```

Verified build (2026-11-29): 516,096 bytes, `XEX2` magic,
sha256 `7aa389b0e9da5842af9c5d72bfca7d4197e6a8029d351c4f716168a17b112a81`.
`sh tools/package.sh` assembles the console bundle + release zip into `dist/`.

`CMakeLists.txt` fails closed with a clear message if `XSDK_ROOT` does not look
like an xsdk tree, rather than producing a host binary by accident.

## Host tests (no console, no cross toolchain)

The protocol-critical C (SHA-1, Base64, WS accept key, JSON reader, screen-colour
math) compiles on the host unchanged:

```sh
make -C xex host-test     # or: sh xex/run_host_tests.sh
make test                 # host tests + Node protocol tests, from repo root
```

## Trying it without a console

`python3 tools/simulator.py` implements the whole protocol in Python and serves
the web app — pair with PIN `246810`.

## On the console

Copy `smartglass-reborn.xex` to the console (e.g. `Hdd1:\Homebrew\SmartGlassReborn\`)
and launch it from your dashboard of choice. Launch-folder convention: it needs
nothing beside the XEX. The TV shows the console IP and pairing PIN; the log
(`xsdk_log` over the network, SDK tooling) carries the same details.
