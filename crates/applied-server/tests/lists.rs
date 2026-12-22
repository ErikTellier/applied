// Lists and functions on a variables page through the HTTP API (docs/specs/plots-and-algebra.md, step 1):
// a list typed as a line, its first values and its count in its result, the summaries that read it, a
// line written f(x) = … that is a function, called by the lines after it, and a long column of numbers
// pasted as one list.

use crate::common;

use std::sync::Arc;

use applied_server::http::App;
use axum::http::StatusCode;
use common::{TempBoard, send_json, serve};
use serde_json::{Value, json};

async fn variables_page(app: &Arc<App>, title: &str) -> i64 {
    let made = send_json(
        app,
        "POST",
        "/v1/pages",
        &json!({ "section": 1, "title": title, "kind": "variables" }),
    )
    .await;
    assert_eq!(made.status, StatusCode::OK, "{:?}", made.json());
    made.json()["id"].as_i64().expect("an id")
}

async fn set(app: &Arc<App>, body: Value) -> Value {
    let answer = send_json(app, "POST", "/v1/variables", &body).await;
    assert_eq!(answer.status, StatusCode::OK, "{:?}", answer.json());
    answer.json()
}

fn line<'a>(answer: &'a Value, name: &str) -> &'a Value {
    answer["variables"]
        .as_array()
        .expect("variables")
        .iter()
        .find(|variable| variable["line"] == json!(name))
        .unwrap_or_else(|| panic!("no line {name}"))
}

#[test]
fn a_list_line_is_summed_up_by_the_lines_that_read_it() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "Measures").await;
        let answer = set(
            &app,
            json!({ "variables": [
                { "home": page, "text": "Times = [12.1, 11.8, 12.6, 13.0, 12.2] s" },
                { "home": page, "text": "Mean = mean(Times)" },
                { "home": page, "text": "Spread = stdev(Times)" },
                { "home": page, "text": "Twice = Times * 2" },
            ] }),
        )
        .await;

        let times = &line(&answer, "Times")["result"];
        assert_eq!(times["text"], json!("[12.1, 11.8, 12.6, … 5 values] s"));
        assert_eq!(times["list"]["count"], json!(5));
        assert_eq!(times["list"]["values"][4], json!(12.2));
        assert_eq!(line(&answer, "Mean")["result"]["text"], json!("12.34 s"));
        assert_eq!(line(&answer, "Spread")["result"]["text"], json!("0.4669 s"));
        assert_eq!(
            line(&answer, "Twice")["result"]["list"]["values"][0],
            json!(24.2)
        );
    });
}

#[test]
fn a_line_written_f_of_x_is_a_function_called_after() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "Drag").await;
        let answer = set(
            &app,
            json!({ "variables": [
                { "home": page, "text": "rho = 1.2 kg/m^3" },
                { "home": page, "text": "Cd = 0.3" },
                { "home": page, "text": "A = 2 m^2" },
                { "home": page, "text": "F(v) = 0.5 rho Cd A v^2" },
                { "home": page, "text": "x = 100" },
                { "home": page, "text": "g(x) = 2x" },
            ] }),
        )
        .await;
        let drag = line(&answer, "F");
        assert_eq!(drag["result"]["text"], json!("Function of v"));
        assert_eq!(drag["result"]["function"]["letters"], json!(["v"]));

        // Typed after: F( calls the function; x in g is g's own, not the line x
        let answer = set(
            &app,
            json!({ "variables": [
                { "home": page, "text": "Force = F(30 m/s)" },
                { "home": page, "text": "Slope = F'(30 m/s)" },
                { "home": page, "text": "Twice = g(4)" },
            ] }),
        )
        .await;
        assert_eq!(line(&answer, "Force")["result"]["text"], json!("324 N"));
        assert_eq!(line(&answer, "Slope")["result"]["text"], json!("21.6 kg/s"));
        assert_eq!(line(&answer, "Twice")["result"]["text"], json!("8"));

        // A derivative kept in a line is a function too, called as one
        set(
            &app,
            json!({ "variables": [{ "home": page, "text": "Drag rate = F'" }] }),
        )
        .await;
        let answer = set(
            &app,
            json!({ "variables": [{ "home": page, "text": "Same = Drag rate(30 m/s)" }] }),
        )
        .await;
        assert_eq!(line(&answer, "Same")["result"]["text"], json!("21.6 kg/s"));
    });
}

#[test]
fn a_long_column_pasted_is_one_list() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "Column").await;
        let values: Vec<String> = (1..=2000).map(|n| format!("{}.5", n)).collect();
        let answer = set(
            &app,
            json!({ "variables": [
                { "home": page, "name": "Load", "input": format!("[{}] N", values.join(", ")) },
                { "home": page, "text": "Total = sum(Load)" },
            ] }),
        )
        .await;
        assert_eq!(
            line(&answer, "Load")["result"]["list"]["count"],
            json!(2000)
        );
        assert_eq!(line(&answer, "Total")["result"]["text"], json!("2.002 MN"));
    });
}

#[test]
fn a_list_in_a_box_reads_the_boxes_pointed() {
    let board = TempBoard::new();

    serve(&board, async |app| {
        let page = variables_page(&app, "Wrong").await;
        let answer = set(
            &app,
            json!({ "variables": [
                { "home": page, "text": "L = [1, 2] m + [1, 2, 3] m" },
                { "home": page, "text": "M = [1 m, 2 s]" },
                { "home": page, "text": "N = [1, 2][3]" },
            ] }),
        )
        .await;
        assert_eq!(
            line(&answer, "L")["result"]["error"],
            json!("One list has 2 values and the other 3")
        );
        assert_eq!(
            line(&answer, "M")["result"]["error"],
            json!("m and s cannot be put in one list")
        );
        assert_eq!(
            line(&answer, "N")["result"]["error"],
            json!("The list has 2 values: there is no value 3")
        );
    });
}
