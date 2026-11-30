let sessionId = localStorage.getItem('documind_sessionId') || null;
let recentFiles = JSON.parse(localStorage.getItem('documind_history')) || [];
let savedChats = JSON.parse(localStorage.getItem('documind_chats')) || {};
let selectedFiles = []; 

// Fallback if DOMPurify fails to load (Security)
function sanitizeHTML(html) {
    if (typeof DOMPurify !== 'undefined') {
        return DOMPurify.sanitize(html, { ADD_ATTR: ['data-page'] });
    }
    return html; 
}

// Helper to manage Send Button state perfectly (Green/Grey)
function updateSendButtonState() {
    const input = document.getElementById('chat-input');
    const sendBtn = document.getElementById('send-btn');
    if (input && sendBtn) {
        sendBtn.disabled = (input.value.trim() === '' && selectedFiles.length === 0);
    }
}

window.onload = function() {
    renderHistory();
    if (sessionId && savedChats[sessionId]) {
        loadHistory(sessionId);
    }

    // File upload listener
    document.getElementById('file-upload').addEventListener('change', function(e) {
        const newFiles = Array.from(e.target.files);
        if (newFiles.length > 0) {
            newFiles.forEach(newFile => {
                if (!selectedFiles.some(f => f.name === newFile.name && f.size === newFile.size)) {
                    selectedFiles.push(newFile);
                }
            });
            renderFilePreviews();
            updateSendButtonState(); // Update button after file select
        }
        e.target.value = ''; 
    });

    // Input listener (backup for inline oninput)
    const chatInput = document.getElementById('chat-input');
    if (chatInput) {
        chatInput.addEventListener('input', updateSendButtonState);
    }

    // Event Delegation for Citations (Per-message sources, fixes global map issue)
    document.getElementById('chat-container').addEventListener('click', (e) => {
        const badge = e.target.closest('.citation-badge');
        if (!badge) return;
        const page = badge.dataset.page;
        const msgDiv = badge.closest('.message');
        const sources = msgDiv._sources || [];
        
        const src = sources.find(s => s.page.replace(/\[|\]/g, '').replace(/Page\s*/, '') === page);
        
        document.getElementById('citation-page-title').innerText = `Page ${page}`;
        document.getElementById('citation-text').innerText = src ? (src.text || 'Source text not available.') : 'Source text not available.';
        document.getElementById('citation-modal').style.display = 'flex';
    });
};

// ---------------- Custom Notification ----------------
function showToast(message, type = 'success') {
    const toast = document.getElementById('custom-toast');
    const toastMsg = document.getElementById('toast-message');
    if (!toast || !toastMsg) return; 
    toastMsg.innerText = message;
    toast.style.display = 'block';
    if (type === 'error') toast.style.background = '#ef4444'; 
    else if (type === 'info') toast.style.background = '#3b82f6'; 
    else toast.style.background = '#10a37f'; 
    setTimeout(() => { toast.style.display = 'none'; }, 4000); 
}

// ---------------- Render File Previews ----------------
function renderFilePreviews() {
    const previewContainer = document.getElementById('file-preview-container');
    if (!previewContainer) return;
    if (selectedFiles.length === 0) {
        previewContainer.style.display = 'none';
        previewContainer.innerHTML = '';
        return;
    }
    previewContainer.innerHTML = '';
    selectedFiles.forEach((file, index) => {
        const fileDiv = document.createElement('div');
        fileDiv.className = 'file-preview-bubble';
        const safeName = file.name.replace(/</g, "&lt;").replace(/>/g, "&gt;");
        fileDiv.innerHTML = `
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>
            <span>${safeName}</span>
            <button class="file-remove-btn" onclick="removeFile(${index})">✕</button>
        `;
        previewContainer.appendChild(fileDiv);
    });
    previewContainer.style.display = 'flex';
}

function removeFile(index) {
    selectedFiles.splice(index, 1);
    renderFilePreviews();
    updateSendButtonState(); // Update button after file removal
}

// ---------------- Sidebar ----------------
function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const mainContent = document.getElementById('main-content');
    const inputArea = document.getElementById('input-area');
    const overlay = document.getElementById('overlay');
    
    sidebar.classList.toggle('active');
    if (sidebar.classList.contains('active')) {
        if (overlay) overlay.classList.add('active');
        if (window.innerWidth > 768) {
            mainContent.classList.add('shifted');
            if(inputArea) inputArea.classList.add('shifted');
        }
    } else {
        if (overlay) overlay.classList.remove('active');
        mainContent.classList.remove('shifted');
        if(inputArea) inputArea.classList.remove('shifted');
    }
}

// ---------------- History ----------------
function renderHistory() {
    const list = document.getElementById('recent-list');
    list.innerHTML = "";
    recentFiles.forEach((file, index) => {
        const div = document.createElement('div');
        div.className = 'chat-item';
        const safeName = file.name.replace(/</g, "&lt;").replace(/>/g, "&gt;");
        div.innerHTML = `
            <span onclick="loadHistory('${file.sessionId}')" style="flex-grow:1; overflow:hidden; text-overflow:ellipsis; cursor:pointer;">${safeName}</span>
            <span class="delete-btn" title="Delete Chat" onclick="deleteHistory('${file.sessionId}')">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
            </span>
        `;
        list.appendChild(div);
    });
}

function clearAllHistory() {
    if (confirm("Delete all history?")) {
        recentFiles = []; savedChats = {};
        localStorage.removeItem('documind_history');
        localStorage.removeItem('documind_chats');
        renderHistory();
        startNewChat();
    }
}

function deleteHistory(id) {
    fetch('/delete_session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: id })
    });
    savedChats = Object.fromEntries(Object.entries(savedChats).filter(([key]) => key !== id));
    localStorage.setItem('documind_chats', JSON.stringify(savedChats));
    recentFiles = recentFiles.filter(f => f.sessionId !== id);
    localStorage.setItem('documind_history', JSON.stringify(recentFiles));
    renderHistory();
    if (sessionId === id) startNewChat();
}

function loadHistory(id) {
    sessionId = id;
    localStorage.setItem('documind_sessionId', sessionId);
    const container = document.getElementById('chat-container');
    container.innerHTML = "";
    const fileData = recentFiles.find(f => f.sessionId === id);
    if (fileData) document.getElementById('file-title').innerText = fileData.name;

    if (!savedChats[id] || !savedChats[id].messages || savedChats[id].messages.length === 0) {
        container.innerHTML = `<div class="message ai"><div class="avatar ai"><svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><circle cx="12" cy="12" r="3"></circle></svg></div><div class="bubble"><p>Chat loaded. Ask a question!</p></div></div>`;
    } else {
        savedChats[id].messages.forEach(msg => addMessage(msg.role, msg.text, msg.sources, msg.prompt, false, msg.msgId));
    }

    document.getElementById('chat-input').disabled = false;
    document.getElementById('voice-btn').disabled = false;
    document.getElementById('chat-search-input').value = '';
    document.getElementById('chat-input').value = '';
    document.querySelectorAll('.message').forEach(m => m.style.display = 'flex');
    
    updateFileFilter();
    updateSendButtonState();
    if (window.innerWidth <= 768 && document.getElementById('sidebar').classList.contains('active')) toggleSidebar();
}

// ---------------- Theme ----------------
function toggleTheme() {
    const body = document.body;
    const icon = document.getElementById('theme-icon');
    if (body.getAttribute('data-theme') === 'dark') {
        body.setAttribute('data-theme', 'light');
        icon.innerHTML = '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>';
    } else {
        body.setAttribute('data-theme', 'dark');
        icon.innerHTML = '<circle cx="12" cy="12" r="5"></circle><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"></path>';
    }
}

// ---------------- New Chat ----------------
function startNewChat() {
    sessionId = null;
    selectedFiles = [];
    localStorage.removeItem('documind_sessionId');
    document.getElementById('chat-container').innerHTML = `<div class="message ai"><div class="avatar ai"><svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><circle cx="12" cy="12" r="3"></circle></svg></div><div class="bubble"><p>Welcome to <strong>DocuMind Pro</strong>. Upload PDFs or ask a question to start.</p></div></div>`;
    document.getElementById('file-title').innerText = "New Session";
    document.getElementById('chat-input').disabled = false;
    document.getElementById('voice-btn').disabled = false;
    document.getElementById('suggestion-box').innerHTML = "";
    document.getElementById('chat-search-input').value = '';
    document.getElementById('chat-input').value = '';
    renderFilePreviews();
    document.getElementById('processing-bar').style.display = 'none';
    document.getElementById('file-filter-container').style.display = 'none';
    document.querySelectorAll('.message').forEach(m => m.style.display = 'flex');
    
    updateSendButtonState();
    if (window.innerWidth <= 768 && document.getElementById('sidebar').classList.contains('active')) toggleSidebar();
}

// ---------------- File Filter Dropdown ----------------
function updateFileFilter() {
    const filterContainer = document.getElementById('file-filter-container');
    const dropdown = document.getElementById('file-filter');
    if (!sessionId || !savedChats[sessionId] || !savedChats[sessionId].files) {
        filterContainer.style.display = 'none';
        return;
    }
    dropdown.innerHTML = `<option value="all">🌐 Ask All PDFs</option>`;
    savedChats[sessionId].files.forEach(file => {
        const opt = document.createElement('option');
        opt.value = file;
        opt.textContent = `📄 ${file}`;
        dropdown.appendChild(opt);
    });
    filterContainer.style.display = 'block';
}

// ---------------- Search & Citations ----------------
let _searchTimer;
function searchInChat() {
    clearTimeout(_searchTimer);
    _searchTimer = setTimeout(() => {
        const query = document.getElementById('chat-search-input').value.toLowerCase();
        document.querySelectorAll('.message').forEach(msg => {
            const bubble = msg.querySelector('.bubble');
            if (!bubble) return;
            const text = bubble.innerText.toLowerCase();
            msg.style.display = (query === "" || text.includes(query)) ? 'flex' : 'none';
        });
    }, 300);
}

function startVoiceInput() {
    if (!('webkitSpeechRecognition' in window)) return alert("Use Chrome for voice input.");
    const recognition = new webkitSpeechRecognition();
    recognition.lang = 'en-US';
    recognition.onstart = function() { document.getElementById('chat-input').placeholder = "Listening..."; };
    recognition.onresult = function(event) {
        document.getElementById('chat-input').value = event.results[0][0].transcript;
        updateSendButtonState();
        document.getElementById('chat-input').placeholder = "Ask a question...";
    };
    recognition.onerror = function() { document.getElementById('chat-input').placeholder = "Ask a question..."; };
    recognition.onend = function() { document.getElementById('chat-input').placeholder = "Ask a question..."; };
    recognition.start();
}

function closeCitation() {
    document.getElementById('citation-modal').style.display = 'none';
}

// ---------------- Send Message ----------------
async function sendMessage() {
    const input = document.getElementById('chat-input');
    const promptText = input.value.trim();
    
    if (!promptText && selectedFiles.length === 0) return;

    if (selectedFiles.length > 0) {
        document.getElementById('send-btn').disabled = true;
        document.getElementById('chat-input').disabled = true;
        document.getElementById('processing-bar').style.display = 'flex';
        document.getElementById('processing-text').innerText = "Uploading files...";
        
        try {
            const clientSessionId = 'temp_' + Date.now();
            const formData = new FormData();
            for (let i = 0; i < selectedFiles.length; i++) {
                formData.append('files', selectedFiles[i], selectedFiles[i].name); 
            }
            formData.append('session_id', clientSessionId);

            const res = await fetch('/upload', { method: 'POST', body: formData });
            const data = await res.json();
            
            document.getElementById('processing-bar').style.display = 'none';

            if (data.session_id) {
                sessionId = data.session_id;
                localStorage.setItem('documind_sessionId', sessionId);
                
                recentFiles.push({ name: data.file_name, sessionId: sessionId });
                localStorage.setItem('documind_history', JSON.stringify(recentFiles));
                savedChats[sessionId] = { files: data.files_list, messages: [] };
                localStorage.setItem('documind_chats', JSON.stringify(savedChats));
                
                renderHistory();
                document.getElementById('file-title').innerText = data.file_name;
                selectedFiles = [];
                renderFilePreviews();
                updateFileFilter();

                if (promptText) {
                    askAI(promptText);
                } else {
                    addMessage('ai', `✅ **${data.file_name}** processed successfully! You can now ask questions.`, [], "", false);
                    document.getElementById('send-btn').disabled = false;
                    document.getElementById('chat-input').disabled = false;
                }
            } else {
                showToast(data.error, "error");
                document.getElementById('send-btn').disabled = false;
                document.getElementById('chat-input').disabled = false;
            }
        } catch (err) {
            showToast("Error uploading files.", "error");
            document.getElementById('processing-bar').style.display = 'none';
            document.getElementById('send-btn').disabled = false;
            document.getElementById('chat-input').disabled = false;
        }
    } 
    else if (promptText && sessionId) {
        askAI(promptText);
    } else if (promptText && !sessionId) {
        showToast("Please upload a PDF first to ask questions.", "info");
    }
}

// ---------------- ASK AI (Streaming with Live Badges) ----------------
async function askAI(promptText) {
    document.getElementById('send-btn').disabled = true;
    document.getElementById('chat-input').disabled = true;
    
    try {
        addMessage('user', promptText);
        document.getElementById('chat-input').value = '';
        
        const container = document.getElementById('chat-container');
        const div = document.createElement('div');
        div.className = 'message ai';
        const msgId = 'msg_' + Date.now() + Math.random().toString(36).substr(2, 5);
        div.dataset.msgId = msgId;
        
        const iconAI = `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><circle cx="12" cy="12" r="3"></circle><path d="M12 2v4m0 12v4M2 12h4m12 0h4M4.93 4.93l2.83 2.83m8.48 8.48l2.83 2.83M4.93 19.07l2.83-2.83m8.48-8.48l2.83-2.83"></path></svg>`;
        div.innerHTML = `<div class="avatar ai">${iconAI}</div><div style="flex-grow: 1; width: 100%; overflow: hidden;"><div class="bubble" id="streaming-bubble" style="word-wrap: break-word;"></div></div>`;
        container.appendChild(div);
        container.scrollTop = container.scrollHeight;

        const bubbleElement = div.querySelector('#streaming-bubble');
        let fullText = "";
        let sourcesArray = [];

        const selectedFile = document.getElementById('file-filter').value;

        const res = await fetch('/chat_stream', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ session_id: sessionId, prompt: promptText, selected_file: selectedFile })
        });

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = ''; 

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            
            let sep;
            while ((sep = buffer.indexOf('\n\n')) !== -1) {
                const event = buffer.slice(0, sep);
                buffer = buffer.slice(sep + 2);
                
                if (event.startsWith('data: ')) {
                    const dataStr = event.slice(6);
                    if (dataStr === '[DONE]') continue;
                    
                    let data;
                    try { data = JSON.parse(dataStr); } catch(e) { continue; }
                    
                    if (data.error) { bubbleElement.innerHTML = `⚠️ Error: ${data.error}`; break; }
                    if (data.token) {
                        fullText += data.token;
                        bubbleElement.innerText = fullText;
                        container.scrollTop = container.scrollHeight;
                    }
                    if (data.sources) {
                        sourcesArray = data.sources;
                    }
                }
            }
        }

        div._sources = sourcesArray;

        let processedText = fullText;
        
        // 1. Normalize Citations (Fixes 【Page X】 and 【Page ?】)
        processedText = processedText.replace(/【Page\s*(\d+)】/gi, '[Page $1]');
        processedText = processedText.replace(/\(Page\s*(\d+)\)/gi, '[Page $1]');
        processedText = processedText.replace(/(?<!\[)\bPage\s*(\d+)\b(?!\])/gi, '[Page $1]');
        processedText = processedText.replace(/【Page\s*\?】|\[Page\s*\?\]/gi, '');

        // 2. Punctuation Fix (Removes extra space before . or ,)
        processedText = processedText.replace(/\]\s+\./g, '].');
        processedText = processedText.replace(/\]\s+,/g, '],');

        // 3. Convert to clickable spans
        processedText = processedText.replace(/\[Page\s*(\d+)\]/gi, (match, p1) => {
            return `<span class="citation-badge" data-page="${p1}">[Page ${p1}]</span>`;
        });

        let finalHtml = sanitizeHTML(marked.parse(processedText));

        let actionsHtml = `
        <div class="actions">
            <span class="action-icon" title="Copy" onclick="copyText(this)"><svg viewBox="0 0 24 24"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg></span>
            <span class="action-icon" title="Download" onclick="downloadText(this)"><svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg></span>
            <span class="action-icon" title="Share" onclick="shareText(this)"><svg viewBox="0 0 24 24"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92z"/></svg></span>
            <span class="action-icon" title="Delete" onclick="deleteMessage(this)"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></span>
        </div>`;
        
        div.querySelector('div:last-child').innerHTML = `<div class="bubble">${finalHtml}</div>${actionsHtml}`;

        if (sessionId && savedChats[sessionId]) {
            if (!savedChats[sessionId].messages) savedChats[sessionId].messages = [];
            savedChats[sessionId].messages.push({ 
                role: 'ai', text: fullText, sources: sourcesArray, prompt: promptText, msgId: msgId 
            });
            localStorage.setItem('documind_chats', JSON.stringify(savedChats));
        }
    } catch (err) {
        console.error(err);
        showToast("Error: " + err.message, "error");
    } finally {
        document.getElementById('chat-input').disabled = false;
        updateSendButtonState(); 
        document.getElementById('chat-input').focus();
    }
}

function handleKeyPress(e) {
    if (e.key === 'Enter') sendMessage();
}

// ---------------- Add Message (For History) ----------------
function addMessage(role, text, sources = [], originalPrompt = "", saveToStorage = true, msgId = null) {
    const container = document.getElementById('chat-container');
    const div = document.createElement('div');
    div.className = `message ${role}`;
    if(!msgId) msgId = 'msg_' + Date.now() + Math.random().toString(36).substr(2, 5);
    div.dataset.msgId = msgId;
    div._sources = sources || [];

    const iconUser = `<svg viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>`;
    const iconAI = `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><circle cx="12" cy="12" r="3"></circle><path d="M12 2v4m0 12v4M2 12h4m12 0h4M4.93 4.93l2.83 2.83m8.48 8.48l2.83 2.83M4.93 19.07l2.83-2.83m8.48-8.48l2.83-2.83"></path></svg>`;
    
    let actionsHtml = '';
    if (role === 'ai') {
        actionsHtml = `<div class="actions">
            <span class="action-icon" title="Copy" onclick="copyText(this)"><svg viewBox="0 0 24 24"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg></span>
            <span class="action-icon" title="Download" onclick="downloadText(this)"><svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg></span>
            <span class="action-icon" title="Share" onclick="shareText(this)"><svg viewBox="0 0 24 24"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92z"/></svg></span>
            <span class="action-icon" title="Delete" onclick="deleteMessage(this)"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></span>
        </div>`;
    } else {
        actionsHtml = `<div class="actions"><span class="action-icon" title="Copy" onclick="copyText(this)"><svg viewBox="0 0 24 24"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg></span></div>`;
    }

    let processedText = text;
    
    // 1. Normalize Citations (Fixes 【Page X】 and 【Page ?】)
    processedText = processedText.replace(/【Page\s*(\d+)】/gi, '[Page $1]');
    processedText = processedText.replace(/\(Page\s*(\d+)\)/gi, '[Page $1]');
    processedText = processedText.replace(/(?<!\[)\bPage\s*(\d+)\b(?!\])/gi, '[Page $1]');
    processedText = processedText.replace(/【Page\s*\?】|\[Page\s*\?\]/gi, '');

    // 2. Punctuation Fix (Removes extra space before . or ,)
    processedText = processedText.replace(/\]\s+\./g, '].');
    processedText = processedText.replace(/\]\s+,/g, '],');

    // 3. Convert to clickable spans
    processedText = processedText.replace(/\[Page\s*(\d+)\]/gi, (match, p1) => {
        return `<span class="citation-badge" data-page="${p1}">[Page ${p1}]</span>`;
    });
    
    let finalHtml = sanitizeHTML(marked.parse(processedText));
    
    div.innerHTML = `<div class="avatar ${role}">${role === 'user' ? iconUser : iconAI}</div><div style="flex-grow: 1; width: 100%; overflow: hidden;"><div class="bubble">${finalHtml}</div>${actionsHtml}</div>`;
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
    
    if (saveToStorage && sessionId && savedChats[sessionId]) {
        if (!savedChats[sessionId].messages) savedChats[sessionId].messages = [];
        savedChats[sessionId].messages.push({ role, text, sources, prompt: originalPrompt, msgId: msgId });
        localStorage.setItem('documind_chats', JSON.stringify(savedChats));
    }
}

// ---------------- Action Functions ----------------
function copyText(el) {
    const bubble = el.closest('.message').querySelector('.bubble');
    if (bubble) { navigator.clipboard.writeText(bubble.innerText); showToast("Text copied!", "success"); }
}
function downloadText(el) {
    const bubble = el.closest('.message').querySelector('.bubble');
    if (bubble) {
        const blob = new Blob([bubble.innerText], { type: 'text/plain' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'DocuMind_Answer.txt'; a.click();
        window.URL.revokeObjectURL(url); showToast("Answer downloaded!", "success");
    }
}
function shareText(el) {
    const bubble = el.closest('.message').querySelector('.bubble');
    if (bubble) {
        if (navigator.share) navigator.share({ title: 'DocuMind Pro', text: bubble.innerText });
        else { navigator.clipboard.writeText(bubble.innerText); showToast("Copied to clipboard!", "info"); }
    }
}
function deleteMessage(el) {
    const msgDiv = el.closest('.message');
    if (!msgDiv || !sessionId || !savedChats[sessionId]) return;
    
    const msgId = msgDiv.dataset.msgId;
    msgDiv.remove();
    
    savedChats[sessionId].messages = (savedChats[sessionId].messages || []).filter(m => m.msgId !== msgId);
    localStorage.setItem('documind_chats', JSON.stringify(savedChats));
}

// ---------------- EXPORT TO PDF ----------------
function exportToPDF() {
    if (!document.querySelector('.message')) { showToast("Koi chat nahi hai export ke liye!", "error"); return; }
    let fileName = prompt("Enter a name for your PDF file:", "DocuMind_Chat_" + new Date().toISOString().slice(0,10));
    if (fileName === null) return; 
    if (!fileName.toLowerCase().endsWith('.pdf')) fileName += '.pdf';

    const exportBtn = document.querySelector('.export-btn');
    const originalText = exportBtn.innerHTML;
    exportBtn.innerHTML = `<span class="spinner" style="border-color:#000; border-top-color:#10a37f;"></span> Generating...`;
    exportBtn.disabled = true;
    showToast("⏳ PDF generate ho rahi hai. Please wait...", "info");

    const element = document.getElementById('chat-container').cloneNode(true);
    element.querySelectorAll('.actions, .spinner, [id^="loader-"]').forEach(e => e.remove());
    element.style.background = '#ffffff'; element.style.color = '#000000';
    element.querySelectorAll('.bubble').forEach(b => { b.style.background = 'transparent'; b.style.color = '#000000'; });
    
    const opt = { margin: 0.5, filename: fileName, image: { type: 'jpeg', quality: 0.98 }, html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' }, jsPDF: { unit: 'in', format: 'a4', orientation: 'portrait' } };
    
    html2pdf().set(opt).from(element).save().then(() => {
        exportBtn.innerHTML = originalText; exportBtn.disabled = false;
        showToast(`✅ "${fileName}" successfully download ho gayi!`, "success");
    }).catch((err) => {
        console.error(err); exportBtn.innerHTML = originalText; exportBtn.disabled = false;
        showToast("❌ PDF export fail ho gaya!", "error");
    });
}