fn main() {
    for path in std::env::args().skip(1) {
        let data = std::fs::read(&path).unwrap();
        let side = ((data.len() / 4) as f64).sqrt() as usize;
        let faces = cube_buddy::vision::debug_faces(&data, side, side);
        println!("{}", serde_json::json!({ "file": path, "faces": faces }));
    }
}
