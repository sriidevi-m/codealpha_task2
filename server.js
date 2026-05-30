const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const app = express();
const db = new sqlite3.Database(path.join(__dirname, 'social.db'));

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function initDatabase() {
  db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      displayName TEXT NOT NULL,
      bio TEXT DEFAULT ''
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      content TEXT NOT NULL,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(userId) REFERENCES users(id)
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      postId INTEGER NOT NULL,
      userId INTEGER NOT NULL,
      content TEXT NOT NULL,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(postId) REFERENCES posts(id),
      FOREIGN KEY(userId) REFERENCES users(id)
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS likes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userId INTEGER NOT NULL,
      postId INTEGER NOT NULL,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(userId, postId),
      FOREIGN KEY(userId) REFERENCES users(id),
      FOREIGN KEY(postId) REFERENCES posts(id)
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS follows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      followerId INTEGER NOT NULL,
      followeeId INTEGER NOT NULL,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(followerId, followeeId),
      FOREIGN KEY(followerId) REFERENCES users(id),
      FOREIGN KEY(followeeId) REFERENCES users(id)
    )`);

    db.get(`SELECT COUNT(*) AS count FROM users`, (err, row) => {
      if (err) {
        console.error(err);
        return;
      }
      if (row.count === 0) {
        const insertUser = db.prepare(`INSERT INTO users (username, displayName, bio) VALUES (?, ?, ?)`);
        insertUser.run('alice', 'Alice', 'Travel lover and coffee fan.');
        insertUser.run('bob', 'Bob', 'Designer building small things.');
        insertUser.finalize(() => {
          db.run(`INSERT INTO posts (userId, content) VALUES (?, ?), (?, ?), (?, ?)`,
            [1, 'Hello world! This is my first post.', 2, 'Building a mini social app with friends.', 1, 'Who else loves sharing ideas?']);
          db.run(`INSERT INTO comments (postId, userId, content) VALUES (?, ?, ?), (?, ?, ?)`,
            [1, 2, 'Nice to meet you here!', 2, 1, 'Great idea, Bob!']);
        });
      }
    });
  });
}

initDatabase();

function queryAll(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows));
  });
}

function queryGet(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => err ? reject(err) : resolve(row));
  });
}

function runSql(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

app.get('/api/users', async (req, res) => {
  try {
    const users = await queryAll(`SELECT id, username, displayName, bio FROM users ORDER BY id`);
    const enriched = await Promise.all(users.map(async (user) => {
      const followers = await queryGet(`SELECT COUNT(*) as count FROM follows WHERE followeeId = ?`, [user.id]);
      const following = await queryGet(`SELECT COUNT(*) as count FROM follows WHERE followerId = ?`, [user.id]);
      return {
        ...user,
        followers: followers.count,
        following: following.count
      };
    }));
    res.json(enriched);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/users/:id', async (req, res) => {
  try {
    const user = await queryGet(`SELECT id, username, displayName, bio FROM users WHERE id = ?`, [req.params.id]);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    const followers = await queryGet(`SELECT COUNT(*) as count FROM follows WHERE followeeId = ?`, [user.id]);
    const following = await queryGet(`SELECT COUNT(*) as count FROM follows WHERE followerId = ?`, [user.id]);
    res.json({
      ...user,
      followers: followers.count,
      following: following.count
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users', async (req, res) => {
  try {
    const { username, displayName, bio } = req.body;
    if (!username || !displayName) {
      return res.status(400).json({ error: 'username and displayName are required' });
    }
    const existing = await queryGet(`SELECT id FROM users WHERE username = ?`, [username]);
    if (existing) {
      return res.status(400).json({ error: 'Username already exists' });
    }
    const result = await runSql(`INSERT INTO users (username, displayName, bio) VALUES (?, ?, ?)`, [username, displayName, bio || '']);
    const user = await queryGet(`SELECT id, username, displayName, bio FROM users WHERE id = ?`, [result.id]);
    res.status(201).json(user);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/posts', async (req, res) => {
  try {
    const posts = await queryAll(`
      SELECT posts.id, posts.content, posts.createdAt, users.id AS userId, users.username, users.displayName
      FROM posts
      JOIN users ON posts.userId = users.id
      ORDER BY posts.createdAt DESC
    `);
    const enriched = await Promise.all(posts.map(async (post) => {
      const likeCount = await queryGet(`SELECT COUNT(*) as count FROM likes WHERE postId = ?`, [post.id]);
      const commentCount = await queryGet(`SELECT COUNT(*) as count FROM comments WHERE postId = ?`, [post.id]);
      return {
        ...post,
        likes: likeCount.count,
        comments: commentCount.count
      };
    }));
    res.json(enriched);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/posts', async (req, res) => {
  try {
    const { userId, content } = req.body;
    if (!userId || !content) {
      return res.status(400).json({ error: 'userId and content are required' });
    }
    const result = await runSql(`INSERT INTO posts (userId, content) VALUES (?, ?)`, [userId, content]);
    const post = await queryGet(`SELECT id, userId, content, createdAt FROM posts WHERE id = ?`, [result.id]);
    res.status(201).json(post);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/posts/:id', async (req, res) => {
  try {
    const postId = req.params.id;
    const userId = req.body.userId || req.query.userId;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }
    const post = await queryGet(`SELECT userId FROM posts WHERE id = ?`, [postId]);
    if (!post) {
      return res.status(404).json({ error: 'Post not found' });
    }
    if (Number(post.userId) !== Number(userId)) {
      return res.status(403).json({ error: 'You can only delete your own posts' });
    }
    await runSql(`DELETE FROM likes WHERE postId = ?`, [postId]);
    await runSql(`DELETE FROM comments WHERE postId = ?`, [postId]);
    await runSql(`DELETE FROM posts WHERE id = ?`, [postId]);
    res.json({ deleted: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/comments', async (req, res) => {
  try {
    const postId = req.query.postId;
    if (!postId) {
      return res.status(400).json({ error: 'postId query parameter is required' });
    }
    const comments = await queryAll(`
      SELECT comments.id, comments.content, comments.createdAt, users.id AS userId, users.username, users.displayName
      FROM comments
      JOIN users ON comments.userId = users.id
      WHERE comments.postId = ?
      ORDER BY comments.createdAt ASC
    `, [postId]);
    res.json(comments);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/comments', async (req, res) => {
  try {
    const { postId, userId, content } = req.body;
    if (!postId || !userId || !content) {
      return res.status(400).json({ error: 'postId, userId, and content are required' });
    }
    const result = await runSql(`INSERT INTO comments (postId, userId, content) VALUES (?, ?, ?)`, [postId, userId, content]);
    const comment = await queryGet(`SELECT comments.id, comments.content, comments.createdAt, users.id AS userId, users.username, users.displayName FROM comments JOIN users ON comments.userId = users.id WHERE comments.id = ?`, [result.id]);
    res.status(201).json(comment);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/posts/:id/like', async (req, res) => {
  try {
    const postId = req.params.id;
    const { userId } = req.body;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }
    const existing = await queryGet(`SELECT id FROM likes WHERE userId = ? AND postId = ?`, [userId, postId]);
    if (existing) {
      await runSql(`DELETE FROM likes WHERE id = ?`, [existing.id]);
      return res.json({ liked: false });
    }
    await runSql(`INSERT INTO likes (userId, postId) VALUES (?, ?)`, [userId, postId]);
    res.json({ liked: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/users/:id/follow', async (req, res) => {
  try {
    const followeeId = req.params.id;
    const { userId, action } = req.body;
    if (!userId || !action) {
      return res.status(400).json({ error: 'userId and action are required' });
    }
    if (String(userId) === String(followeeId)) {
      return res.status(400).json({ error: 'You cannot follow yourself' });
    }
    if (action === 'follow') {
      await runSql(`INSERT OR IGNORE INTO follows (followerId, followeeId) VALUES (?, ?)`, [userId, followeeId]);
      return res.json({ following: true });
    }
    await runSql(`DELETE FROM follows WHERE followerId = ? AND followeeId = ?`, [userId, followeeId]);
    res.json({ following: false });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/users/:id/following-status', async (req, res) => {
  try {
    const followeeId = req.params.id;
    const userId = req.query.userId;
    if (!userId) {
      return res.status(400).json({ error: 'userId query parameter is required' });
    }
    const follow = await queryGet(`SELECT id FROM follows WHERE followerId = ? AND followeeId = ?`, [userId, followeeId]);
    res.json({ following: Boolean(follow) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/posts/:id/liked-status', async (req, res) => {
  try {
    const postId = req.params.id;
    const userId = req.query.userId;
    if (!userId) {
      return res.status(400).json({ error: 'userId query parameter is required' });
    }
    const like = await queryGet(`SELECT id FROM likes WHERE userId = ? AND postId = ?`, [userId, postId]);
    res.json({ liked: Boolean(like) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/profile/:id', async (req, res) => {
  try {
    const user = await queryGet(`SELECT id, username, displayName, bio FROM users WHERE id = ?`, [req.params.id]);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const posts = await queryAll(`SELECT id, content, createdAt FROM posts WHERE userId = ? ORDER BY createdAt DESC`, [req.params.id]);
    const followers = await queryGet(`SELECT COUNT(*) as count FROM follows WHERE followeeId = ?`, [req.params.id]);
    const following = await queryGet(`SELECT COUNT(*) as count FROM follows WHERE followerId = ?`, [req.params.id]);
    res.json({
      ...user,
      followers: followers.count,
      following: following.count,
      posts
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
