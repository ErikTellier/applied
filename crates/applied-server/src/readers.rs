// The connections the routes read the project's file through. There was one: a description that took a second
// made every other request wait that second for it, though SQLite lets them all read at once. There are a
// few, and a request takes one that is free: it waits only when all are held.
//
// The one let go last is taken first, so that a server asked one thing at a time reads through the same
// connection, whose pages are in memory. The others are opened with a smaller memory for that reason.

use std::ops::{Deref, DerefMut};
use std::path::Path;
use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};

use rusqlite::Connection;

use crate::db::{DbError, open};

/// How many there are: the slow reads that may run at once, and one more for the others. A browser asks six
/// things at once at most, nearly all under a ms.
pub const READERS: usize = 4;

// What the connections past the first keep in memory, at most, in KiB (as SQLite takes it, negative): the
// first keeps what `open` gives it
const OTHERS_CACHE_KIB: i64 = -16_000;

/// Readers
///
/// Usage:  `readers.take()`, a connection until it is dropped.
/// Fields: connections: each at its place for good, so that its address names it (`App::engine`); free: the
///         places of those nobody holds, the last let go at the end; freed: told as one is let go
pub struct Readers {
    connections: Vec<Mutex<Connection>>,
    free: Mutex<Vec<usize>>,
    freed: Condvar,
}

/// Reader
///
/// Usage:  a connection to read with, held; given back as it is dropped.
pub struct Reader<'a> {
    // Let go before its place is given back: the fields are dropped in this order
    connection: MutexGuard<'a, Connection>,
    _place: Place<'a>,
}

struct Place<'a> {
    readers: &'a Readers,
    at: usize,
}

impl Readers {
    /// open
    ///
    /// Args:    path: the project's file, migrated
    /// Returns: READERS connections to it
    pub fn open(path: &Path) -> Result<Readers, DbError> {
        let mut connections = Vec::with_capacity(READERS);

        for at in 0..READERS {
            let connection = open(path)?;

            if at > 0 {
                connection.pragma_update(None, "cache_size", OTHERS_CACHE_KIB)?;
            }

            connections.push(Mutex::new(connection));
        }

        Ok(Readers {
            free: Mutex::new((0..connections.len()).rev().collect()),
            connections,
            freed: Condvar::new(),
        })
    }

    /// take
    ///
    /// Returns: a free connection, once there is one
    pub fn take(&self) -> Reader<'_> {
        // A request that failed while it held one leaves nothing behind: it only read, and what it had begun
        // was rolled back as it was dropped. So a poisoned lock is taken as any other
        let mut free = self.free.lock().unwrap_or_else(PoisonError::into_inner);
        let at = loop {
            match free.pop() {
                Some(at) => break at,
                None => {
                    free = self
                        .freed
                        .wait(free)
                        .unwrap_or_else(PoisonError::into_inner);
                }
            }
        };
        drop(free);

        Reader {
            connection: self.connections[at]
                .lock()
                .unwrap_or_else(PoisonError::into_inner),
            _place: Place { readers: self, at },
        }
    }
}

impl Drop for Place<'_> {
    fn drop(&mut self) {
        self.readers
            .free
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(self.at);
        self.readers.freed.notify_one();
    }
}

impl Deref for Reader<'_> {
    type Target = Connection;

    fn deref(&self) -> &Connection {
        &self.connection
    }
}

impl DerefMut for Reader<'_> {
    fn deref_mut(&mut self) -> &mut Connection {
        &mut self.connection
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    // A file of the test's own, removed at the end with what SQLite keeps beside it
    struct File(std::path::PathBuf);

    impl Drop for File {
        fn drop(&mut self) {
            for end in ["", "-wal", "-shm"] {
                let mut path = self.0.clone().into_os_string();
                path.push(end);
                let _ = std::fs::remove_file(path);
            }
        }
    }

    fn file(name: &str) -> File {
        File(std::env::temp_dir().join(format!("applied-readers-{name}-{}", std::process::id())))
    }

    #[test]
    fn gives_the_last_let_go_and_waits_only_when_all_are_held() {
        let file = file("held");
        let readers = Readers::open(&file.0).unwrap();
        let address = |reader: &Reader<'_>| std::ptr::from_ref::<Connection>(reader) as usize;
        let first = address(&readers.take());
        assert_eq!(address(&readers.take()), first);

        let mut held: Vec<Reader<'_>> = (0..READERS).map(|_| readers.take()).collect();
        let mut places: Vec<usize> = held.iter().map(address).collect();
        places.sort_unstable();
        places.dedup();
        assert_eq!(places.len(), READERS);

        std::thread::scope(|scope| {
            let (tell, told) = std::sync::mpsc::channel();
            let readers = &readers;
            scope.spawn(move || {
                let reader = readers.take();
                tell.send(address(&reader)).unwrap();
            });
            assert!(told.recv_timeout(Duration::from_millis(50)).is_err());
            let last = held.pop().unwrap();
            let freed = address(&last);
            drop(last);
            assert_eq!(told.recv_timeout(Duration::from_secs(10)), Ok(freed));
        });
    }

    #[test]
    fn gives_back_the_one_of_a_request_that_failed() {
        let file = file("failed");
        let readers = Readers::open(&file.0).unwrap();

        for _ in 0..=READERS {
            let failed = std::thread::scope(|scope| {
                scope
                    .spawn(|| {
                        let mut reader = readers.take();
                        let _snapshot = reader.transaction().unwrap();
                        panic!("a request that fails, on purpose");
                    })
                    .join()
            });
            assert!(failed.is_err());
        }

        let mut reader = readers.take();
        assert!(reader.is_autocommit());
        reader.transaction().unwrap();
    }
}
