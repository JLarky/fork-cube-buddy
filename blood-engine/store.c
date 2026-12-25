#include <stddef.h>
#include <stdint.h>

enum { INPUT_CAP = 1024 * 1024, OUTPUT_CAP = 4 * 1024 * 1024 };

static uint8_t input_buf[INPUT_CAP];
static uint8_t output_buf[OUTPUT_CAP];
static uint32_t output_len;
static uint32_t scan_size;
static uint32_t scan_n;
static uint32_t scan_live;

uint8_t *engine_input_ptr(void) { return input_buf; }
uint32_t engine_input_cap(void) { return INPUT_CAP; }
uint8_t *engine_output_ptr(void) { return output_buf; }
uint32_t engine_output_len(void) { return output_len; }
void engine_set_output_len(uint32_t n) { output_len = n > OUTPUT_CAP ? OUTPUT_CAP : n; }

void engine_set_scan(uint32_t size, uint32_t n, uint32_t live) {
    scan_size = size;
    scan_n = n;
    scan_live = live;
}

typedef uint32_t (*visit_fn)(const uint8_t *, size_t, uint8_t *, size_t, uint32_t, uint32_t, uint32_t);

uint32_t engine_with_bufs(uint32_t n, visit_fn visit) {
    if (n > INPUT_CAP) n = INPUT_CAP;
    uint32_t result = visit(input_buf, n, output_buf, OUTPUT_CAP, scan_size, scan_n, scan_live);
    output_len = result > OUTPUT_CAP ? OUTPUT_CAP : result;
    return result;
}

// Kept buffers. blood 0.0.20 cannot lend a Blood Vec after its 24-byte header
// is moved into C and the source is zeroed: any later len/view traps. Each slot
// is therefore a C-owned block, lent back as a slice.
enum { SLOT_COUNT = 4 };
static uint8_t *slot_ptr[SLOT_COUNT];
static uint32_t slot_len[SLOT_COUNT];
static uint32_t slot_n8[SLOT_COUNT];
static uint32_t slot_n16[SLOT_COUNT];
static uint32_t slot_n32[SLOT_COUNT];
static uint32_t slot_off16[SLOT_COUNT];
static uint32_t slot_off32[SLOT_COUNT];

#ifdef __wasm__
extern uint32_t blood_alloc(uint32_t n, uint32_t align);
extern void blood_free(uint32_t p, uint32_t n);
static uint8_t *slot_alloc(uint32_t n) {
    return (uint8_t *)(uintptr_t)blood_alloc(n, 16);
}
static void slot_free(uint8_t *p, uint32_t n) {
    blood_free((uint32_t)(uintptr_t)p, n);
}
#else
#include <stdlib.h>
static uint8_t *slot_alloc(uint32_t n) { return (uint8_t *)malloc(n); }
static void slot_free(uint8_t *p, uint32_t n) { (void)n; free(p); }
#endif

static void slot_drop(uint32_t slot) {
    if (slot >= SLOT_COUNT || !slot_ptr[slot]) return;
    slot_free(slot_ptr[slot], slot_len[slot]);
    slot_ptr[slot] = 0;
    slot_len[slot] = 0;
    slot_n8[slot] = 0;
    slot_n16[slot] = 0;
    slot_n32[slot] = 0;
    slot_off16[slot] = 0;
    slot_off32[slot] = 0;
}

static uint32_t align2(uint32_t n) { return (n + 1u) & ~1u; }
static uint32_t align4(uint32_t n) { return (n + 3u) & ~3u; }

void engine_slot_ensure3(uint32_t slot, uint32_t n8, uint32_t n16, uint32_t n32) {
    if (slot >= SLOT_COUNT) return;
    uint32_t off16 = align2(n8);
    uint32_t off32 = align4(off16 + n16 * 2u);
    uint32_t len = off32 + n32 * 4u;
    if (slot_ptr[slot] && slot_len[slot] == len && slot_n8[slot] == n8 && slot_n16[slot] == n16 && slot_n32[slot] == n32) return;
    slot_drop(slot);
    slot_len[slot] = len;
    slot_n8[slot] = n8;
    slot_n16[slot] = n16;
    slot_n32[slot] = n32;
    slot_off16[slot] = off16;
    slot_off32[slot] = off32;
    if (len == 0) return;
    slot_ptr[slot] = slot_alloc(len);
    if (!slot_ptr[slot]) { slot_len[slot] = 0; return; }
    for (uint32_t i = 0; i < len; i++) slot_ptr[slot][i] = 0;
}

void engine_slot_ensure(uint32_t slot, uint32_t len) {
    engine_slot_ensure3(slot, len, 0, 0);
}

void engine_slot_replace(uint32_t slot, uint32_t len) {
    if (slot >= SLOT_COUNT) return;
    slot_drop(slot);
    engine_slot_ensure(slot, len);
}

uint32_t engine_slot_ptr(uint32_t slot) {
    if (slot >= SLOT_COUNT || !slot_ptr[slot]) return 0;
    return (uint32_t)(uintptr_t)slot_ptr[slot];
}

uint32_t engine_slot_len(uint32_t slot) {
    if (slot >= SLOT_COUNT) return 0;
    return slot_len[slot];
}

// Blood passes a slice as a pointer and a size_t.
typedef uint64_t (*visit_run)(
    uint8_t *, size_t,
    uint16_t *, size_t,
    uint32_t *, size_t,
    const uint8_t *, size_t,
    uint8_t *, size_t
);

uint64_t engine_slot_run(
    uint32_t slot,
    visit_run visit,
    const uint8_t *query,
    size_t query_len,
    uint8_t *answer,
    size_t answer_len
) {
    if (slot >= SLOT_COUNT || !slot_ptr[slot] || !visit) return 0;
    uint8_t *base = slot_ptr[slot];
    return visit(
        base, slot_n8[slot],
        (uint16_t *)(base + slot_off16[slot]), slot_n16[slot],
        (uint32_t *)(base + slot_off32[slot]), slot_n32[slot],
        query, query_len,
        answer, answer_len
    );
}

// Opaque Blood-owned search state. Zero means there is no active search.
static uint64_t engine_search_handle[2];
uint64_t engine_handle_get(uint32_t index) { return index < 2 ? engine_search_handle[index] : 0; }
void engine_handle_set(uint32_t index, uint64_t handle) { if (index < 2) engine_search_handle[index] = handle; }
