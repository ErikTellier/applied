// Twenty formulas set as on paper (docs/specs/formulas-for-people.md, item 30), as both sides of the board
// read them: packages/contracts/fixtures/set-formulas.json, written from the engine's own layout by
// `APPLIED_FIXTURES=1 cargo test -p applied-server --test set_formulas`. The page's reading is checked by
// packages/contracts/test/board.set-formula.spec.ts.

use applied_contracts::set_formula::{fit_set, read_set};
use applied_server::formulas_set::set_text;
use serde_json::{Value, json};

const TEXTS: [&str; 20] = [
    "Q = 1/n A R_h^(2/3) S^(1/2)",
    "vec(q) = -K grad(h)",
    "P + H + V^2/2g = \"constant\"",
    "E = m c^2",
    "x = (-b + sqrt(b^2 - 4a c))/(2a)",
    "sum(k^2; k = 1..n)",
    "product(k; k = 1..n)",
    "int(exp(-x^2); x = 0..infinity)",
    "lim(sin(x)/x; x -> 0) = 1",
    "d/dx x^n = n x^(n - 1)",
    "partial u/partial t = alpha (partial^2 u)/(partial x^2)",
    "div(vec(E)) = rho/epsilon_0",
    "delta = P L^3/(48 E I)",
    "A = pi/4 * (D^2 - d^2)",
    "sqrt(1 + sqrt(1 + sqrt(x)))",
    "|x - x_0| <= 3 mm",
    "1/(1 + 1/(1 + 1/x))",
    "max(Cables; 2) * 3",
    "hat(x) ≈ dot(y) ± 0.5",
    "a = b + c\n+ 2,5 / d",
];

// What a formula reads as: its sizes, its letters and its rules, and how it fits half its width
fn case(text: &str) -> Value {
    let written = set_text(text, true);
    let set = read_set(&written);
    let (scale, cut) = fit_set(set.clone(), set.width * 0.5);

    json!({
        "text": text,
        "set": &*written,
        "width": set.width,
        "ascent": set.ascent,
        "descent": set.descent,
        "letters": set.letters.iter()
            .map(|one| json!([one.code.to_string(), one.x, one.y, one.size]))
            .collect::<Vec<_>>(),
        "rules": set.rules.iter()
            .map(|one| json!([one.x, one.y, one.width, one.height]))
            .collect::<Vec<_>>(),
        "half": json!({
            "scale": scale,
            "width": cut.width,
            "letters": cut.letters.len(),
            "rules": cut.rules.len(),
        }),
    })
}

// Two values alike, their numbers to a millionth
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => {
            (a.as_f64().unwrap_or(0.0) - b.as_f64().unwrap_or(1.0)).abs() < 1e-6
        }
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(a, b))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len()
                && a.iter()
                    .all(|(key, a)| b.get(key).is_some_and(|b| same(a, b)))
        }
        _ => a == b,
    }
}

#[test]
fn reads_each_formula_as_the_page_does() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../packages/contracts/fixtures/set-formulas.json"
    );
    let cases: Vec<Value> = TEXTS.iter().map(|text| case(text)).collect();

    if std::env::var("APPLIED_FIXTURES").is_ok() {
        std::fs::write(path, json!(cases).to_string()).expect("the fixtures are written");
    }

    let kept: Vec<Value> =
        serde_json::from_str(&std::fs::read_to_string(path).expect("the fixtures are there"))
            .expect("JSON");
    assert_eq!(kept.len(), cases.len());

    for (kept, now) in kept.iter().zip(&cases) {
        assert!(same(kept, now), "{}", now["text"]);
    }
}
