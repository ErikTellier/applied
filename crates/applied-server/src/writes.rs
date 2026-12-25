// The requests that write, counted while the server works on them (docs/specs/live-layer.md, "The page goes"). A page
// that goes takes its connection with it, and the server would drop the request where it stood: here it is ended all the
// same, and the desktop app, about to end, waits for it.

use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::time::Duration;

use axum::extract::{Request, State};
use axum::http::Method;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};

use crate::db::DbError;
use crate::http::{App, HttpError};

#[derive(Default)]
struct Count {
    begun: u64,
    going: usize,
}

/// Writes
///
/// Usage:  a server's: `begin` as a request that writes comes, what it returns dropped once it is ended.
#[derive(Default)]
pub struct Writes {
    count: Mutex<Count>,
    ended: Condvar,
}

/// Going
///
/// Usage:  a request being worked on, until dropped.
pub struct Going(Arc<Writes>);

impl Drop for Going {
    fn drop(&mut self) {
        self.0
            .count
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .going -= 1;
        self.0.ended.notify_all();
    }
}

impl Writes {
    /// begin
    ///
    /// Returns: the request counted, until this is dropped
    pub fn begin(self: &Arc<Self>) -> Going {
        let mut count = self.count.lock().unwrap_or_else(PoisonError::into_inner);
        count.begun += 1;
        count.going += 1;
        drop(count);
        self.ended.notify_all();

        Going(self.clone())
    }

    /// begun
    ///
    /// Returns: how many have come since the server started
    pub fn begun(&self) -> u64 {
        self.count
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .begun
    }

    /// wait
    ///
    /// Args:    begun: how many must have come; within: the longest to wait
    /// Returns: whether they have, and none is worked on any more; blocks the thread until then
    pub fn wait(&self, begun: u64, within: Duration) -> bool {
        let count = self.count.lock().unwrap_or_else(PoisonError::into_inner);
        let (count, late) = self
            .ended
            .wait_timeout_while(count, within, |count| {
                count.begun < begun || count.going > 0
            })
            .unwrap_or_else(PoisonError::into_inner);

        drop(count);

        !late.timed_out()
    }
}

/// ended
///
/// Usage:  the layer around the API's routes: a request that writes is counted, and ended even though the page that
///         sent it is gone. The others are dropped with it, as nobody reads their answer.
pub async fn ended(State(app): State<Arc<App>>, request: Request, next: Next) -> Response {
    if matches!(*request.method(), Method::GET | Method::HEAD) {
        return next.run(request).await;
    }

    let going = app.writes.begin();
    let answer = tokio::spawn(async move {
        let _going = going;
        next.run(request).await
    });

    answer
        .await
        .unwrap_or_else(|error| HttpError::from(DbError::from(error.to_string())).into_response())
}
