// Run the 2x2 corner detector on square RGBA frames; print JSON lines.
fn main() {
    for path in std::env::args().skip(1) {
        let data = std::fs::read(&path).unwrap();
        let side = ((data.len() / 4) as f64).sqrt() as usize;
        let t = std::time::Instant::now();
        let corners = cube_buddy::vision::detect2(&data, side, side);
        eprintln!("{path}: {:?}", t.elapsed());
        println!("{}", serde_json::json!({ "file": path, "corners": corners }));
    }
}
