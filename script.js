// --- 1. الإعدادات والتحقق من الهوية ---
const firebaseConfig = {
    apiKey: "AIzaSyBn5lhXP6mK7wCTixhSEqEeC9BDG-8McY",
    authDomain: "nicksm-c6c71.firebaseapp.com",
    projectId: "nicksm-c6c71",
    storageBucket: "nicksm-c6c71.firebasestorage.app",
    messagingSenderId: "512971642548",
    appId: "1:512971642548:web:ad8c925cc6f5d20e6f29e1"
};
if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();

const DEV_ID = "MAZEN_DEV_001"; 
let myID = localStorage.getItem('nx_id');
let myName = localStorage.getItem('nx_name');
let myUsername = localStorage.getItem('nx_username'); 

// --- [تحديث] نظام الإيموجيات المطور لـ Nexus Ultra ---

function toggleAllEmojis() {
    const shelf = document.getElementById('emoji-shelf');
    if (shelf.style.display === 'none' || shelf.style.display === '') {
        shelf.style.display = 'block';
        generateEmojis(); 
    } else {
        shelf.style.display = 'none';
    }
}

function generateEmojis() {
    const container = document.getElementById('emoji-container') || document.getElementById('e-target');
    if (!container) return; 
    if (container.innerHTML !== "") return; 

    const emojiRanges = [
        [0x1F600, 0x1F64F], [0x1F680, 0x1F6C5], [0x1F300, 0x1F320],
        [0x1F400, 0x1F4D0], [0x2702, 0x27B0], [0x1F490, 0x1F49F]
    ];

    emojiRanges.forEach(range => {
        for (let i = range[0]; i <= range[1]; i++) {
            const emoji = String.fromCodePoint(i);
            const span = document.createElement('span');
            span.innerText = emoji;
            span.style.cssText = "font-size: 25px; cursor: pointer; padding: 5px; transition: 0.2s; display: inline-block;";
            span.onclick = (e) => {
                e.stopPropagation(); 
                const input = document.getElementById('m-in');
                input.value += emoji;
                input.focus();
            };
            container.appendChild(span);
        }
    });
}

// --- نظام الدخول المطور (مازن) ---
async function startSystem() {
    if(!myID || !myName || !myUsername) {
        let inputName = prompt("مرحباً بك! إدخال اسمك المستعار:").trim();
        let inputUser = prompt("اختر اسم مستخدم فريد:").trim().replace("@", "");
        if(!inputName || !inputUser) return location.reload();

        const userRef = db.collection("users_credentials").doc(inputUser);
        const doc = await userRef.get();

        if (doc.exists) {
            let pass = prompt("أدخل كلمة المرور:");
            if (pass === doc.data().password) {
                loginUser(doc.data().uid, doc.data().name, inputUser);
            } else { alert("خطأ!"); location.reload(); }
        } else {
            let newPass = prompt("أنشئ كلمة مرور:");
            let finalID = "User_" + Math.random().toString(36).substr(2,9);
            if((inputName.includes("مازن") || inputUser.includes("Mazen")) && prompt("رمز المطور الخاص:") === "779030275") {
                finalID = DEV_ID; inputName = "مازن (المطور)"; inputUser = "Mazen_Dev";
            }
            await userRef.set({ uid: finalID, password: newPass, name: inputName });
            loginUser(finalID, inputName, inputUser);
        }
    }
}

function loginUser(id, name, user) {
    localStorage.setItem('nx_id', id); localStorage.setItem('nx_name', name);
    localStorage.setItem('nx_username', user); location.reload();
}
if(!myID) startSystem();

// --- 2. نظام الإدارة والمشرفين ---
let moderators = [];
db.collection("moderators").onSnapshot(s => {
    moderators = s.docs.map(d => d.id);
    const adminTools = document.getElementById('admin-tools');
    if(adminTools) {
        if (myID === DEV_ID || moderators.includes(myID)) {
            adminTools.style.display = 'flex';
            createAdminButtons(); 
        } else {
            adminTools.style.display = 'none';
        }
    }
});

function createAdminButtons() {
    const nav = document.getElementById('admin-tools');
    if(!nav) return;
    nav.innerHTML = ""; 
    if(myID === DEV_ID) {
        const delAllBtn = document.createElement('button');
        delAllBtn.innerText = "حذف الكل 💣";
        delAllBtn.onclick = deleteAllMessages;
        delAllBtn.className = "admin-btn";
        delAllBtn.style.background = "#ff4444";
        nav.appendChild(delAllBtn);
    }
    const banBtn = document.createElement('button');
    banBtn.innerText = "المحظورين 🚫";
    banBtn.onclick = showBannedList;
    banBtn.className = "admin-btn";
    nav.appendChild(banBtn);

    const searchBtn = document.createElement('button');
    searchBtn.innerText = "بحث 🔍";
    searchBtn.onclick = searchMessages;
    searchBtn.className = "admin-btn";
    nav.appendChild(searchBtn);
}

// --- 3. السحب للرد واستقبال الرسائل ---
let startX = 0; let currentBubble = null;
function setupSwipe() {
    const sc = document.getElementById('chat-screen');
    sc.addEventListener('touchstart', e => {
        currentBubble = e.target.closest('.bubble');
        if (currentBubble) startX = e.touches[0].clientX;
    }, {passive: true});
    sc.addEventListener('touchmove', e => {
        if (!currentBubble) return;
        let diff = startX - e.touches[0].clientX;
        if (diff > 0 && diff < 80) currentBubble.style.transform = `translateX(-${diff}px)`;
    }, {passive: true});
    sc.addEventListener('touchend', e => {
        if (!currentBubble) return;
        let diff = startX - e.changedTouches[0].clientX;
        if (diff > 50) openReply(currentBubble.querySelector('.msg-text')?.innerText || "رسالة");
        currentBubble.style.transform = 'translateX(0)'; currentBubble = null;
    });
}

function openReply(content) {
    const rp = document.getElementById('reply-preview');
    if(rp) {
        document.getElementById('rp-content').innerText = content;
        rp.style.display = 'flex';
        document.getElementById('m-in').focus();
    }
}

db.collection("chat_messages").orderBy("time", "asc").onSnapshot(snap => {
    const sc = document.getElementById('chat-screen');
    sc.innerHTML = "";
    snap.forEach(doc => {
        const d = doc.data();
        const isMe = (d.uid === myID);
        const isDev = (d.uid === DEV_ID);
        const isMod = moderators.includes(d.uid);

        let timeStr = "";
        if (d.time && d.time.toDate) {
            const dt = d.time.toDate();
            timeStr = dt.getHours() + ":" + (dt.getMinutes() < 10 ? '0' : '') + dt.getMinutes();
        }

        const div = document.createElement('div');
        div.className = `msg-row ${isMe ? 'is-me' : 'is-other'}`;
        div.innerHTML = `
            <div class="bubble" oncontextmenu="showMenu(event, '${doc.id}', '${d.uid}', '${d.name}')">
                <span style="color:${isDev ? '#00d2ff' : (isMod ? '#4caf50' : '#888')}; font-size:10px; font-weight:bold; display:block; margin-bottom:2px;">
                    ${d.name} ${isDev ? '(المطور)' : (isMod ? '(مشرف)' : '')}
                </span>
                ${d.replyTo ? `<div class="reply-box" style="background:rgba(0,0,0,0.2); border-right:3px solid #00d2ff; padding:5px; border-radius:5px; margin:4px 0; font-size:10px;">${d.replyTo}</div>` : ''}
                <div class="msg-text">${d.text}</div>
                <div style="font-size: 8px; color: rgba(255,255,255,0.4); text-align: left; margin-top: 4px; font-family: sans-serif;">
                    ${timeStr}
                </div>
            </div>
        `;
        sc.appendChild(div);
    });
    sc.scrollTop = sc.scrollHeight;
    setupSwipe();
});

// --- 4. أوامر الإدارة (Menu) ---
function showMenu(e, msgId, sId, sName) {
    e.preventDefault();
    const menu = document.getElementById('context-menu');
    let x = e.clientX || (e.touches ? e.touches[0].clientX : 0);
    let y = e.clientY || (e.touches ? e.touches[0].clientY : 0);
    menu.style.display = 'block';
    menu.style.left = (x + 160 > window.innerWidth ? x - 160 : x) + 'px';
    menu.style.top = y + 'px';

    const isDev = (myID === DEV_ID);
    const isMod = moderators.includes(myID);

    let html = `<div class="menu-item" onclick="openReply('${sName}: رد')">رد ↩️</div>`;
    if(sId === myID || isDev || isMod) {
        html += `<div class="menu-item" onclick="deleteMsg('${msgId}')">حذف 🗑️</div>`;
    }
    if((isDev || isMod) && sId !== myID && sId !== DEV_ID) {
        html += `<div class="menu-item" style="color:#ff4444" onclick="blockUser('${sId}', '${sName}')">حظر عالمي 🚫</div>`;
        if(isDev) {
            const targetIsMod = moderators.includes(sId);
            html += `<div class="menu-item" style="color:#4caf50" onclick="toggleMod('${sId}', ${!targetIsMod})">
                ${targetIsMod ? 'سحب إشراف' : 'تعيين مشرف'} 🎖️
            </div>`;
        }
    }
    document.getElementById('menu-action').innerHTML = html;
    document.addEventListener('click', () => menu.style.display = 'none', {once: true});
}

async function deleteMsg(id) { await db.collection('chat_messages').doc(id).delete(); }
async function blockUser(id, name) { if(confirm(`هل تريد حظر ${name} نهائياً؟`)) await db.collection("blacklist").doc(id).set({name}); }
async function toggleMod(id, status) { status ? await db.collection("moderators").doc(id).set({}) : await db.collection("moderators").doc(id).delete(); }

async function deleteAllMessages() {
    if (confirm("سيتم حذف جميع الرسائل نهائياً، هل أنت متأكد؟")) {
        const snap = await db.collection("chat_messages").get();
        const batch = db.batch();
        snap.forEach(doc => batch.delete(doc.ref));
        await batch.commit();
    }
}

async function showBannedList() {
    const snap = await db.collection("blacklist").get();
    let list = "المحظورين:\n";
    let ids = [];
    snap.forEach(doc => {
        list += `- ${doc.data().name} (${doc.id})\n`;
        ids.push(doc.id);
    });
    if(ids.length === 0) return alert("لا يوجد محظورين");
    let res = prompt(list + "\nأدخل ID لفك الحظر:");
    if(res && ids.includes(res)) await db.collection("blacklist").doc(res).delete();
}

function searchMessages() {
    const q = prompt("بحث عن:").toLowerCase();
    if(!q) return;
    document.querySelectorAll('.msg-row').forEach(r => r.style.display = r.innerText.toLowerCase().includes(q) ? "flex" : "none");
}

// دالة إرسال النص المحدثة بميزة التمرير التلقائي السلس
async function sendText() {
    const inp = document.getElementById('m-in');
    const sc = document.getElementById('chat-screen');
    
    if(!inp.value.trim()) return;
    
    let data = { 
        uid: myID, 
        name: myName, 
        text: inp.value, 
        time: firebase.firestore.FieldValue.serverTimestamp() 
    };
    
    const rp = document.getElementById('reply-preview');
    if(rp && rp.style.display === 'flex') data.replyTo = document.getElementById('rp-content').innerText;
    
    await db.collection("chat_messages").add(data);
    
    inp.value = ""; if(rp) rp.style.display = 'none';

    // التمرير التلقائي لأسفل فور الإرسال
    setTimeout(() => {
        sc.scrollTo({ top: sc.scrollHeight, behavior: 'smooth' });
    }, 100); 
}

db.collection("blacklist").doc(myID).onSnapshot(doc => {
    const screen = document.getElementById('banned-screen');
    if(screen && myID !== DEV_ID) screen.style.display = doc.exists ? 'flex' : 'none';
});
