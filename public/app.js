const userSelect = document.getElementById('userSelect');
const profileForm = document.getElementById('profileForm');
const showProfileBtn = document.getElementById('showProfileBtn');
const postForm = document.getElementById('postForm');
const feed = document.getElementById('feed');
const profilePanel = document.getElementById('profilePanel');
const profileView = document.getElementById('profileView');

let currentUser = null;

async function fetchJson(url, options = {}) {
  const res = await fetch(url, options);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || res.statusText);
  }
  return res.json();
}

async function loadUsers() {
  const users = await fetchJson('/api/users');
  userSelect.innerHTML = users.map(user => `
    <option value="${user.id}">${user.displayName} (@${user.username})</option>
  `).join('');
  const stored = localStorage.getItem('socialCurrentUser');
  if (stored && users.some(u => u.id === Number(stored))) {
    currentUser = Number(stored);
  } else {
    currentUser = users.length ? users[0].id : null;
  }
  if (currentUser) {
    userSelect.value = currentUser;
    localStorage.setItem('socialCurrentUser', String(currentUser));
  }
  renderProfilePanel(users.find(u => u.id === Number(userSelect.value)));
  return users;
}

function renderProfilePanel(user) {
  const setupPanel = document.getElementById('setupPanel');
  if (user) {
    setupPanel.classList.add('hidden');
  } else {
    setupPanel.classList.remove('hidden');
  }
}

async function refreshFeed() {
  const posts = await fetchJson('/api/posts');
  feed.innerHTML = posts.map(post => renderPostItem(post)).join('');
  bindFeedActions();
}

function renderPostItem(post) {
  return `
    <article class="feed-item" data-post-id="${post.id}">
      <div class="post-header">
        <div class="post-author">
          <strong>${post.displayName}</strong>
          <span class="meta-info">@${post.username} · ${new Date(post.createdAt).toLocaleString()}</span>
        </div>
        <span class="meta-info">${post.likes} likes · ${post.comments} comments</span>
      </div>
      <div class="post-body"><p>${escapeHtml(post.content)}</p></div>
      <div class="post-actions">
        <button class="action-btn like-btn" data-post-id="${post.id}">Like</button>
        <button class="action-btn profile-btn" data-user-id="${post.userId}">Profile</button>
        <button class="action-btn comment-toggle-btn" data-post-id="${post.id}">Comments</button>
        ${currentUser === Number(post.userId) ? `<button class="action-btn delete-btn" data-post-id="${post.id}">Delete</button>` : ''}
      </div>
      <div class="comment-block hidden" id="comments-${post.id}">
        <div class="comments-list"></div>
        <form class="comment-form" data-post-id="${post.id}">
          <textarea name="comment" placeholder="Write a comment..." required></textarea>
          <button type="submit">Comment</button>
        </form>
      </div>
    </article>
  `;
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, tag => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[tag]);
}

function bindFeedActions() {
  document.querySelectorAll('.like-btn').forEach(button => {
    button.addEventListener('click', async () => {
      await fetchJson(`/api/posts/${button.dataset.postId}/like`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: currentUser })
      });
      await refreshFeed();
    });
  });

  document.querySelectorAll('.profile-btn').forEach(button => {
    button.addEventListener('click', async () => {
      const profile = await fetchJson(`/api/profile/${button.dataset.userId}`);
      profileView.innerHTML = `
        <h2>${profile.displayName}</h2>
        <p class="meta-info">@${profile.username}</p>
        <p>${escapeHtml(profile.bio)}</p>
        <div class="profile-summary">
          <span>Followers: ${profile.followers}</span>
          <span>Following: ${profile.following}</span>
          <span>Posts: ${profile.posts.length}</span>
        </div>
        <div class="profile-posts">
          <h3>${profile.displayName}'s posts</h3>
          ${profile.posts.map(post => `<div class="feed-item"><p>${escapeHtml(post.content)}</p><span class="meta-info">${new Date(post.createdAt).toLocaleString()}</span></div>`).join('')}
        </div>
      `;
      profilePanel.classList.remove('hidden');
    });
  });

  document.querySelectorAll('.delete-btn').forEach(button => {
    button.addEventListener('click', async () => {
      if (!confirm('Delete this post?')) return;
      await fetchJson(`/api/posts/${button.dataset.postId}?userId=${currentUser}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' }
      });
      await refreshFeed();
    });
  });

  document.querySelectorAll('.comment-toggle-btn').forEach(button => {
    button.addEventListener('click', async () => {
      const panel = document.getElementById(`comments-${button.dataset.postId}`);
      panel.classList.toggle('hidden');
      if (!panel.classList.contains('hidden')) {
        await loadComments(button.dataset.postId);
      }
    });
  });

  document.querySelectorAll('.comment-form').forEach(form => {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const comment = form.querySelector('textarea[name="comment"]').value.trim();
      if (!comment) return;
      await fetchJson('/api/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId: form.dataset.postId, userId: currentUser, content: comment })
      });
      form.reset();
      await loadComments(form.dataset.postId);
      await refreshFeed();
    });
  });
}

async function loadComments(postId) {
  const comments = await fetchJson(`/api/comments?postId=${postId}`);
  const commentList = document.querySelector(`#comments-${postId} .comments-list`);
  if (!commentList) return;
  commentList.innerHTML = comments.map(c => `
    <div class="comment">
      <strong>${c.displayName}</strong> <span class="meta-info">@${c.username}</span>
      <p>${escapeHtml(c.content)}</p>
    </div>
  `).join('');
}

profileForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const username = document.getElementById('username').value.trim();
  const displayName = document.getElementById('displayName').value.trim();
  const bio = document.getElementById('bio').value.trim();
  if (!username || !displayName) return;
  const user = await fetchJson('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, displayName, bio })
  });
  currentUser = user.id;
  localStorage.setItem('socialCurrentUser', String(currentUser));
  await loadUsers();
  await refreshFeed();
  profileForm.reset();
});

postForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const content = document.getElementById('postContent').value.trim();
  if (!content || !currentUser) return;
  await fetchJson('/api/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: currentUser, content })
  });
  document.getElementById('postContent').value = '';
  await refreshFeed();
});

userSelect.addEventListener('change', () => {
  currentUser = Number(userSelect.value);
  localStorage.setItem('socialCurrentUser', String(currentUser));
});

showProfileBtn.addEventListener('click', async () => {
  if (!currentUser) return;
  const profile = await fetchJson(`/api/profile/${currentUser}`);
  profileView.innerHTML = `
    <h2>${profile.displayName}</h2>
    <p class="meta-info">@${profile.username}</p>
    <p>${escapeHtml(profile.bio)}</p>
    <div class="profile-summary">
      <span>Followers: ${profile.followers}</span>
      <span>Following: ${profile.following}</span>
      <span>Posts: ${profile.posts.length}</span>
    </div>
    <div class="profile-posts">
      <h3>My posts</h3>
      ${profile.posts.map(post => `<div class="feed-item"><p>${escapeHtml(post.content)}</p><span class="meta-info">${new Date(post.createdAt).toLocaleString()}</span></div>`).join('')}
    </div>
  `;
  profilePanel.classList.remove('hidden');
});

window.addEventListener('DOMContentLoaded', async () => {
  await loadUsers();
  await refreshFeed();
});
