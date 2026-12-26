//! The order book alone: a snapshot, then a batch applied as a whole or not at
//! all. `cargo run -p spectra-examples --example book`

use rust_decimal::Decimal;
use spectra_book::{BookLevel, BookStore};
use spectra_canonical_v1::BookSide;

fn level(quantity: i64) -> BookLevel {
    BookLevel {
        quantity_base: Some(Decimal::from(quantity)),
        quantity_quote: None,
        quantity_contracts: None,
        order_count: None,
    }
}

fn main() {
    let price = |units: i64| Decimal::from(units);
    let mut book = BookStore::new();
    book.apply_snapshot(vec![(price(99), level(2))], vec![(price(101), level(1))])
        .expect("valid snapshot");
    // One bad level rejects the whole batch.
    let rejected = book.apply_batch(vec![
        (BookSide::Bid, price(100), level(1)),
        (BookSide::Ask, price(102), level(-1)),
    ]);
    assert!(rejected.is_err() && book.bids().len() == 1);
    book.apply_batch(vec![(BookSide::Bid, price(100), level(1))])
        .expect("valid batch");
    println!("best bid {:?}", book.bids().keys().next_back());
}
