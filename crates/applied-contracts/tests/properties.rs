// Property tests of the binary formats (docs/specs/faster-safer-development.md, item 7): a chunk or
// an arrows' snapshot made of random values is written, read back, and written again. A fault in a
// codec loses or damages a board without a sign, so the formats are held to what they promise on
// inputs nobody wrote by hand: what is read is what was written, and writing it again gives the
// same bytes. The TypeScript side has the same properties (packages/contracts/test/properties.spec.ts)
// and the shared fixtures hold the two languages to each other, on generated chunks too.

use applied_contracts::arrow::{ArrowEnd, ArrowFields, decode_arrows, encode_arrows};
use applied_contracts::brick::{Brick, Bricks};
use applied_contracts::chunk::{decode_chunk, encode_chunk};
use proptest::prelude::*;

// A brick inside the chunk (cx, cy) with values any person could give it
fn brick(cx: i64, cy: i64) -> impl Strategy<Value = Brick> {
    let origin = |c: i64| c as f64 * 32768.0;
    // Places are kept to the nearest 1/32, so a place made of 32nds reads back exactly
    let place = (0u32..32768 * 32).prop_map(|steps| f64::from(steps) / 32.0);
    let flags = (
        0u8..8,
        0u8..8,
        0u8..3,
        0u8..3,
        0u8..8,
        0u8..3,
        0u8..6,
        0u8..2,
    );
    let words = (
        "\\PC{0,40}",
        proptest::collection::vec(1u32..1_000_000, 0..4).prop_map(|ids| {
            ids.into_iter()
                .enumerate()
                .map(|(i, id)| id * 4 + i as u32)
                .collect()
        }),
        0u16..360,
        0u8..2,
    );

    // The values past the columns every brick has: its font, its layer and the frame holding it
    let extras = (0u8..16, 0u8..2, "\\PC{0,12}", 0u32..100, 0u8..2);

    (
        place.clone(),
        place,
        1u16..2000,
        1u16..2000,
        flags,
        words,
        extras,
    )
        .prop_map(
            move |(x, y, width, height, flags, (text, groups, angle, locked), extras)| {
                let (font, hidden, name, parent, clip) = extras;
                let (fill, color, border, dashed, text_size, align, shape, hand_sized) = flags;

                Brick {
                    x: origin(cx) + x,
                    y: origin(cy) + y,
                    width: f32::from(width),
                    height: f32::from(height),
                    fill,
                    color,
                    border,
                    dashed,
                    text_size,
                    align,
                    shape,
                    hand_sized,
                    text,
                    groups,
                    angle,
                    locked,
                    font,
                    hidden,
                    name,
                    parent,
                    clip,
                    ..Brick::default()
                }
            },
        )
}

// A chunk: its place, and its bricks sorted as they are drawn (by order, then by id)
fn chunk() -> impl Strategy<Value = (i64, i64, Vec<(u32, Brick)>)> {
    (-20i64..20, -20i64..20).prop_flat_map(|(cx, cy)| {
        proptest::collection::vec((0u32..40, brick(cx, cy)), 0..12)
            .prop_map(move |bricks| (cx, cy, bricks))
    })
}

fn columns(rows: &[(u32, Brick)]) -> (Bricks, Vec<u64>) {
    let mut sorted: Vec<(u32, Brick)> = rows.to_vec();
    sorted.sort_by_key(|(order, _)| *order);
    let mut bricks = Bricks::default();
    let mut ids = Vec::new();

    for (i, (order, row)) in sorted.iter().enumerate() {
        bricks.push(&Brick {
            order: *order,
            ..row.clone()
        });
        ids.push(1 + i as u64 * 3);
    }

    (bricks, ids)
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(300))]

    // A chunk read back holds every brick as it was written, and written again is the same bytes
    #[test]
    fn a_chunk_read_back_is_the_chunk_written((cx, cy, rows) in chunk()) {
        let (bricks, ids) = columns(&rows);
        let bytes = encode_chunk(cx, cy, &bricks, &ids).expect("a chunk of valid bricks");
        let decoded = decode_chunk(&bytes).expect("a chunk just written");

        prop_assert_eq!((decoded.cx, decoded.cy), (cx, cy));
        prop_assert_eq!(&decoded.ids, &ids);
        prop_assert_eq!(&decoded.bricks, &bricks);
        prop_assert_eq!(encode_chunk(cx, cy, &decoded.bricks, &decoded.ids).unwrap(), bytes);
    }
}

fn end() -> impl Strategy<Value = ArrowEnd> {
    // Places go through float32, so the values are exact in it
    let exact = (-100_000i32..100_000).prop_map(|n| f64::from(n) / 8.0);

    (
        proptest::option::of(1u64..100_000),
        0u8..4,
        (0u8..=16).prop_map(|n| f64::from(n) / 16.0),
        exact.clone(),
        exact,
    )
        .prop_map(|(brick, side, at, x, y)| ArrowEnd {
            brick,
            side,
            at,
            x,
            y,
            arrow: None,
            carried: false,
        })
}

fn arrow() -> impl Strategy<Value = ArrowFields> {
    let line = (1u8..3, any::<bool>(), 0u8..14, 0u8..14, 0u8..3, 0u8..8);
    let label = (
        "\\PC{0,30}",
        0u8..4,
        (0u8..=16).prop_map(|n| f64::from(n) / 16.0),
    );
    let bends = proptest::collection::vec((-4000i32..4000).prop_map(|n| f64::from(n) / 4.0), 0..8)
        .prop_map(|mut values| {
            // Bends come as pairs, x then y
            values.truncate(values.len() / 2 * 2);
            values
        });

    (end(), end(), line, label, bends, any::<bool>()).prop_map(
        |(start, end, line, label, bends, locked)| {
            let (width, dashed, start_head, end_head, route, color) = line;
            let (text, text_size, label_at) = label;

            ArrowFields {
                start,
                end,
                width,
                dashed,
                start_head,
                end_head,
                route,
                bends,
                text,
                text_size,
                label_at,
                color,
                groups: Vec::new(),
                locked,
                line_width: 0,
                text_px: 0,
                line_height: 0,
                dotted: false,
                order: None,
                hidden: false,
                name: String::new(),
                definition: String::new(),
            }
        },
    )
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(300))]

    // Arrows read back are the arrows written, and written again are the same bytes
    #[test]
    fn arrows_read_back_are_the_arrows_written(arrows in proptest::collection::vec(arrow(), 0..8)) {
        let ids: Vec<u64> = (0..arrows.len() as u64).map(|i| 10 + i * 2).collect();
        let bytes = encode_arrows(&ids, &arrows).expect("arrows of valid values");
        let (read_ids, read) = decode_arrows(&bytes).expect("arrows just written");

        prop_assert_eq!(&read_ids, &ids);
        prop_assert_eq!(&read, &arrows);
        prop_assert_eq!(encode_arrows(&read_ids, &read).unwrap(), bytes);
    }
}
