// BigQuery Release Notes Viewer Front-End Logic

document.addEventListener('DOMContentLoaded', () => {
    // State Management
    let state = {
        title: '',
        feedUrl: '',
        entries: [],          // Raw feed entries (grouped by date)
        flatUpdates: [],      // Flat list of individual updates (extracted from entries)
        filteredUpdates: [],  // Filtered flat updates based on query & active pill
        activeTypeFilter: 'all',
        searchQuery: '',
        selectedUpdateId: null,
        activeTemplate: 'standard',
        theme: localStorage.getItem('bq-theme') || 'dark'
    };

    // DOM Elements
    const elements = {
        html: document.documentElement,
        themeToggle: document.getElementById('theme-toggle'),
        refreshBtn: document.getElementById('refresh-btn'),
        syncIcon: document.getElementById('sync-icon'),
        searchInput: document.getElementById('search-input'),
        clearSearch: document.getElementById('clear-search'),
        filterPillsList: document.getElementById('filter-pills-list'),
        skeletonLoader: document.getElementById('skeleton-loader'),
        releasesFeed: document.getElementById('releases-feed'),
        emptyFeedState: document.getElementById('empty-feed-state'),
        resetFiltersBtn: document.getElementById('reset-filters-btn'),
        
        // Detail View Panel
        detailEmptyState: document.getElementById('detail-empty-state'),
        detailContent: document.getElementById('detail-content'),
        detailType: document.getElementById('detail-type'),
        detailDateStr: document.getElementById('detail-date-str'),
        detailTitle: document.getElementById('detail-title'),
        detailSourceLink: document.getElementById('detail-source-link'),
        detailBody: document.getElementById('detail-body'),
        
        // Stats
        statTotal: document.getElementById('stat-total'),
        statFeatures: document.getElementById('stat-features'),
        statBreaking: document.getElementById('stat-breaking'),
        
        // Composer
        tweetTextarea: document.getElementById('tweet-textarea'),
        charCounter: document.getElementById('char-counter'),
        tweetBtn: document.getElementById('tweet-btn'),
        templateButtons: document.querySelectorAll('.tpl-btn'),
    };

    // Tweet templates definitions (pre-populated & formatted with character limit check)
    const tweetTemplates = {
        standard: (update, entry) => {
            const prefix = `BigQuery Update (${entry.date}) - [${update.type}]: `;
            const suffix = `\n\nDetails: ${entry.link} #BigQuery #GoogleCloud`;
            const reservedLen = prefix.length + 23 + 24; // 23 for url, 24 for formatting/tags
            const maxBodyLen = 280 - reservedLen;
            let body = update.text;
            if (body.length > maxBodyLen) {
                body = body.substring(0, maxBodyLen - 3) + "...";
            }
            return `${prefix}${body}${suffix}`;
        },
        excited: (update, entry) => {
            const prefix = `🚀 BigQuery updates for ${entry.date}!\n\nCheck out the new [${update.type}]:\n`;
            const suffix = `\n\nRead more: ${entry.link} #GoogleCloud #BigQuery`;
            const reservedLen = prefix.length + 23 + 26; // 23 for url, 26 for spacing/tags
            const maxBodyLen = 280 - reservedLen;
            let body = update.text;
            if (body.length > maxBodyLen) {
                body = body.substring(0, maxBodyLen - 3) + "...";
            }
            return `${prefix}${body}${suffix}`;
        },
        short: (update, entry) => {
            const prefix = `⚡ BQ ${update.type} (${entry.date}): `;
            const suffix = ` ${entry.link}`;
            const reservedLen = prefix.length + 23 + 1; // 23 for url, 1 for space
            const maxBodyLen = 280 - reservedLen;
            let body = update.text;
            if (body.length > maxBodyLen) {
                body = body.substring(0, maxBodyLen - 3) + "...";
            }
            return `${prefix}${body}${suffix}`;
        },
        question: (update, entry) => {
            const prefix = `Thoughts on this new BigQuery ${update.type}?\n\n"`;
            const suffix = `"\n\nFull release notes: ${entry.link} #GoogleCloud #DataEngineering`;
            const reservedLen = prefix.length + 23 + 47; // 23 for url, 47 for static text
            const maxBodyLen = 280 - reservedLen;
            let body = update.text;
            if (body.length > maxBodyLen) {
                body = body.substring(0, maxBodyLen - 3) + "...";
            }
            return `${prefix}${body}${suffix}`;
        }
    };

    // Initialize Theme
    elements.html.setAttribute('data-theme', state.theme);

    // Theme Toggle Handler
    elements.themeToggle.addEventListener('click', () => {
        state.theme = state.theme === 'dark' ? 'light' : 'dark';
        elements.html.setAttribute('data-theme', state.theme);
        localStorage.setItem('bq-theme', state.theme);
    });

    // Character Counter & Twitter Length Estimator
    function getTwitterLength(text) {
        const urlRegex = /https?:\/\/[^\s]+/g;
        const urls = text.match(urlRegex) || [];
        let length = text.length;
        for (const url of urls) {
            length = length - url.length + 23; // Twitter counts any link as 23 characters
        }
        return length;
    }

    function updateCharCount() {
        const text = elements.tweetTextarea.value;
        const length = getTwitterLength(text);
        elements.charCounter.textContent = `${length} / 280`;
        
        elements.charCounter.className = 'char-counter';
        if (length > 260 && length <= 280) {
            elements.charCounter.classList.add('warning');
            elements.tweetBtn.disabled = false;
        } else if (length > 280) {
            elements.charCounter.classList.add('danger');
            elements.tweetBtn.disabled = true;
        } else {
            elements.tweetBtn.disabled = false;
        }
    }

    elements.tweetTextarea.addEventListener('input', updateCharCount);

    // Fetch Release Notes
    async function fetchReleases() {
        showLoadingState();
        try {
            const response = await fetch('/api/releases');
            if (!response.ok) throw new Error('Network response was not ok');
            const data = await response.json();
            
            state.title = data.title;
            state.feedUrl = data.feed_url;
            state.entries = data.entries;
            
            // Flatten updates so we can filter and search individually
            flattenUpdates();
            calculateStats();
            updateFilterBadges();
            applyFilters();
            
            // Auto-select first update if available
            if (state.filteredUpdates.length > 0) {
                selectUpdate(state.filteredUpdates[0].id);
            } else {
                showEmptyDetailState();
            }
            
        } catch (error) {
            console.error('Error fetching release notes:', error);
            alert('Failed to load release notes. Please check your backend server.');
            showErrorState();
        } finally {
            hideLoadingState();
        }
    }

    // Flatten group entries into a flat array of updates with parent reference
    function flattenUpdates() {
        state.flatUpdates = [];
        state.entries.forEach(entry => {
            entry.updates.forEach(update => {
                state.flatUpdates.push({
                    ...update,
                    parentEntry: entry // Keep reference to parent date/link/etc.
                });
            });
        });
    }

    // UI State Management
    function showLoadingState() {
        elements.syncIcon.classList.add('spinning');
        elements.refreshBtn.disabled = true;
        elements.skeletonLoader.style.display = 'block';
        elements.releasesFeed.style.display = 'none';
        elements.emptyFeedState.style.display = 'none';
    }

    function hideLoadingState() {
        elements.syncIcon.classList.remove('spinning');
        elements.refreshBtn.disabled = false;
        elements.skeletonLoader.style.display = 'none';
        elements.releasesFeed.style.display = 'flex';
    }

    function showErrorState() {
        elements.skeletonLoader.style.display = 'none';
        elements.releasesFeed.style.display = 'none';
        elements.emptyFeedState.style.display = 'flex';
    }

    // Select Update Action
    function selectUpdate(updateId) {
        state.selectedUpdateId = updateId;
        const update = state.flatUpdates.find(u => u.id === updateId);
        if (!update) return;

        // Visual highlights
        document.querySelectorAll('.release-card').forEach(card => {
            if (card.dataset.id === updateId) {
                card.classList.add('selected');
            } else {
                card.classList.remove('selected');
            }
        });

        // Show details panel
        elements.detailEmptyState.style.display = 'none';
        elements.detailContent.style.display = 'flex';

        // Set Details Content
        elements.detailType.textContent = update.type;
        elements.detailType.setAttribute('data-type', update.type);
        elements.detailDateStr.textContent = update.parentEntry.date;
        
        // Clean headline for the update detail view
        let bodySnippet = update.text.split('.')[0] || "Release update";
        if (bodySnippet.length > 80) bodySnippet = bodySnippet.substring(0, 77) + "...";
        elements.detailTitle.textContent = bodySnippet;
        
        elements.detailSourceLink.href = update.parentEntry.link;
        elements.detailBody.innerHTML = update.html;

        // Render composer preview
        renderTweetComposer(update);
    }

    function showEmptyDetailState() {
        elements.detailEmptyState.style.display = 'flex';
        elements.detailContent.style.display = 'none';
    }

    // Stats Calculation
    function calculateStats() {
        const total = state.flatUpdates.length;
        const features = state.flatUpdates.filter(u => u.type.toLowerCase() === 'feature').length;
        const breaking = state.flatUpdates.filter(u => u.type.toLowerCase() === 'breaking').length;
        
        elements.statTotal.textContent = total;
        elements.statFeatures.textContent = features;
        elements.statBreaking.textContent = breaking;
    }

    // Filter pill count badges
    function updateFilterBadges() {
        const counts = {
            all: state.flatUpdates.length,
            Feature: state.flatUpdates.filter(u => u.type === 'Feature').length,
            Breaking: state.flatUpdates.filter(u => u.type === 'Breaking').length,
            Issue: state.flatUpdates.filter(u => u.type === 'Issue').length,
            Announcement: state.flatUpdates.filter(u => u.type === 'Announcement').length,
            Change: state.flatUpdates.filter(u => u.type === 'Change').length
        };

        for (const [key, val] of Object.entries(counts)) {
            const el = document.querySelector(`.count-${key.toLowerCase()}`);
            if (el) el.textContent = val;
        }
    }

    // Filters and search logic
    function applyFilters() {
        const q = state.searchQuery.toLowerCase().trim();
        const type = state.activeTypeFilter;

        state.filteredUpdates = state.flatUpdates.filter(update => {
            const matchesType = (type === 'all' || update.type === type);
            const matchesSearch = !q || 
                                  update.text.toLowerCase().includes(q) || 
                                  update.type.toLowerCase().includes(q) ||
                                  update.parentEntry.date.toLowerCase().includes(q);
            return matchesType && matchesSearch;
        });

        renderReleasesFeed();
    }

    // Render left feed list
    function renderReleasesFeed() {
        elements.releasesFeed.innerHTML = '';
        
        if (state.filteredUpdates.length === 0) {
            elements.emptyFeedState.style.display = 'flex';
            showEmptyDetailState();
            return;
        }
        
        elements.emptyFeedState.style.display = 'none';

        state.filteredUpdates.forEach(update => {
            const card = document.createElement('div');
            card.className = `release-card ${update.id === state.selectedUpdateId ? 'selected' : ''}`;
            card.dataset.id = update.id;
            card.dataset.type = update.type;
            card.setAttribute('data-type', update.type);

            // Create highlight for search query
            let previewText = update.text;
            if (previewText.length > 130) {
                previewText = previewText.substring(0, 127) + '...';
            }
            if (state.searchQuery) {
                const regex = new RegExp(`(${escapeRegExp(state.searchQuery)})`, 'gi');
                previewText = previewText.replace(regex, '<mark>$1</mark>');
            }

            card.innerHTML = `
                <div class="card-header">
                    <span class="type-badge" data-type="${update.type}">${update.type}</span>
                    <span class="card-date">${update.parentEntry.date}</span>
                </div>
                <div class="card-preview">${previewText}</div>
            `;

            card.addEventListener('click', () => selectUpdate(update.id));
            elements.releasesFeed.appendChild(card);
        });
    }

    // Escape regex helpers
    function escapeRegExp(string) {
        return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    // Search and Input triggers
    elements.searchInput.addEventListener('input', (e) => {
        state.searchQuery = e.target.value;
        if (state.searchQuery) {
            elements.clearSearch.style.display = 'block';
        } else {
            elements.clearSearch.style.display = 'none';
        }
        applyFilters();
    });

    elements.clearSearch.addEventListener('click', () => {
        elements.searchInput.value = '';
        state.searchQuery = '';
        elements.clearSearch.style.display = 'none';
        applyFilters();
    });

    // Reset Filters action button
    elements.resetFiltersBtn.addEventListener('click', () => {
        elements.searchInput.value = '';
        state.searchQuery = '';
        elements.clearSearch.style.display = 'none';
        state.activeTypeFilter = 'all';
        
        document.querySelectorAll('.pill').forEach(pill => {
            if (pill.dataset.type === 'all') {
                pill.classList.add('active');
            } else {
                pill.classList.remove('active');
            }
        });
        
        applyFilters();
    });

    // Filter pills click behavior
    elements.filterPillsList.addEventListener('click', (e) => {
        const pill = e.target.closest('.pill');
        if (!pill) return;

        document.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');

        state.activeTypeFilter = pill.dataset.type;
        applyFilters();
    });

    // Tweet Composer Layout Controller
    function renderTweetComposer(update) {
        const templateFn = tweetTemplates[state.activeTemplate];
        const tweetText = templateFn(update, update.parentEntry);
        
        elements.tweetTextarea.value = tweetText;
        updateCharCount();
    }

    // Template Button triggers
    elements.templateButtons.forEach(btn => {
        btn.addEventListener('click', (e) => {
            elements.templateButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');

            state.activeTemplate = btn.dataset.tpl;
            const update = state.flatUpdates.find(u => u.id === state.selectedUpdateId);
            if (update) {
                renderTweetComposer(update);
            }
        });
    });

    // Post to Twitter/X Web Intent
    elements.tweetBtn.addEventListener('click', () => {
        const text = elements.tweetTextarea.value;
        if (!text) return;
        
        const twitterIntentUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
        window.open(twitterIntentUrl, '_blank', 'width=550,height=420,toolbar=0,status=0');
    });

    // Refresh button event listener
    elements.refreshBtn.addEventListener('click', fetchReleases);

    // Initial Fetch on load
    fetchReleases();
});
