cmake_minimum_required(VERSION 3.25)
project(smartglass-reborn C)

# Built with xsdk's toolchain file:
#   cmake -S . -B build -G Ninja -DCMAKE_TOOLCHAIN_FILE=$XSDK_ROOT/cmake/xsdk.cmake
# XSDK_ROOT is derived from the toolchain file's location by xsdk itself.
add_executable(smartglass-reborn
    src/main.c
    src/sg_http.c
    src/sg_ws.c
    src/sg_state.c
    src/sg_json.c
    src/sg_util.c
    src/sg_sha1.c
)
set_target_properties(smartglass-reborn PROPERTIES C_STANDARD 17 C_EXTENSIONS ON)
target_compile_options(smartglass-reborn PRIVATE -Wall -Wextra -Werror)
target_include_directories(smartglass-reborn PRIVATE src)

# Title ID 0x53475242 = "SGRB"; its own ID keeps saves/config apart.
xsdk_add_xex(smartglass-reborn TITLE_ID 0x53475242 NAME "SmartGlass Reborn" VERSION 1.0.0.0)
