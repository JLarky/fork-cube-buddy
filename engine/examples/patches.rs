// Dump sticker patches of a square RGBA frame as JSON lines for debugging.
fn main() {
    for path in std::env::args().skip(1) {
        let data = std::fs::read(&path).unwrap();
        let side = ((data.len() / 4) as f64).sqrt() as usize;
        let patches = cube_buddy::vision::debug_patches(&data, side, side);
        println!("{}", serde_json_lite(&path, &patches));
    }
}
fn serde_json_lite(path: &str, patches: &[[f32; 5]]) -> String {
    let items: Vec<String> = patches.iter().map(|p| format!("[{},{},{},{},{}]", p[0], p[1], p[2], p[3], p[4])).collect();
    format!("{{\"file\":\"{}\",\"patches\":[{}]}}", path, items.join(","))
}
