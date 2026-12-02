# Paralel ajanlar için worktree akışı — uygulama planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aynı depoda paralel çalışan worktree oturumları için ortak dosya uyarısı, "Ana dala al" (ajan + fast-forward) ve temizlik.

**Architecture:** git ile ilgili her şey yeni `src/main/worktrees.js`'te: saf karar fonksiyonları (test edilir) ve git komutları (geçici depoda test edilir). `SessionManager` depo bilgisini önbellekte tutar, "ana dala al" durumunu (`landing`) yönetir, tur sonunda kontrol edip birleştirir. Arayüz yeni `src/renderer/worktrees.js`'te: başlıktaki ⎇/⚠, ⎇ penceresi, sol listedeki ⚠.

**Tech Stack:** Electron, Node (`child_process.execFile` ile git), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-03-worktree-akisi-design.md`

## Global Constraints

- Ana dala ekleme yalnızca `git merge --ff-only <dal>` ile; ORKESTRA asla düz `git merge` ya da `rebase` çalıştırmaz, asla push yapmaz.
- Birleşmemiş işi silmek (`worktree remove --force`, `branch -D`) yalnızca kullanıcının açık onayından sonra.
- Ana dal = ana klasörde açık olan dal; ad varsayılmaz. Ana klasör dalda değilse "Ana dala al" pasif.
- Arayüz metinleri Türkçe; kod adları İngilizce, tam ve açık (kullanıcının CLAUDE.md kuralları: erken return, ~30 satırı geçen fonksiyon bölünür, her yeni dosyanın başında 1-2 satır açıklama).
- Repo herkese açık: testlerde ve örneklerde gerçek proje/kişi adı yok.
- Commit mesajlarında AI imzası yok.

## Review Focus

1. **Ajan çakışmayı çözmeden turu bitirir** (MERGE_HEAD var ya da kirli klasör) → ORKESTRA birleştirmez, "takıldı" + sebep gösterir. (Task 1 `landingCheck` testi + Task 3 testi)
2. **Ana klasörde kullanıcının commit'lenmemiş değişikliği birleştirilecek dosyada** → `--ff-only` reddeder; ana klasör aynen kalır, git'in mesajı gösterilir. (Task 2 testi)
3. **"Ana dala al" görevi kuyrukta başka işlerin arkasında** → önceki işlerin tur sonları kontrolü tetiklemez. (Task 3 testi)
4. **Silinmek istenen worktree'de commit'lenmemiş iş ya da birleşmemiş commit** → güvenli silme reddeder, ne kaybolacağı listelenir. (Task 2 testi)
5. **Worktree ORKESTRA dışında açılmış ya da oturumu kapalı** → "Ana dala al" oturumu açar/yeniden başlatır, sonra görevi gönderir. (Task 3 testi)

---

### Task 1: Saf karar fonksiyonları

**Files:**
- Create: `src/main/worktrees.js`
- Test: `test/worktrees.test.js`

**Interfaces:**
- Produces:
  - `parseWorktreeList(porcelain: string) -> Array<{ path: string, branch: string|null, isMain: boolean }>` — `git worktree list --porcelain` çıktısı; ilk kayıt ana klasördür; `branch refs/heads/x` → `'x'`, `detached` → `null`.
  - `sharedFiles(entries: Array<{ key: string, label: string, files: string[], mainChanged: string[] }>, mainLabel: string) -> { [key]: Array<{ file: string, with: string[] }> }` — her worktree için, dosyalarının diğer worktree'lerin `files`'ı ve kendi `mainChanged`'i ile kesişimi; `with` etiketleri alfabetik, dosyalar alfabetik.
  - `landingCheck(facts: { dirty: boolean, merging: boolean, mainIsAncestor: boolean, mainFolderBranch: string|null, mainBranch: string }) -> { ok: true } | { ok: false, reason: string }`.
  - `LAND_PROMPT(mainBranch: string) -> string` — tasarımdaki 5 maddelik metin, `<ana dal>` yerine `mainBranch`.

- [ ] **Step 1: Write the failing tests** (`test/worktrees.test.js`)

```js
test('worktree list: main first, branches and detached heads', () => {
  const out = 'worktree /r\nHEAD aaa\nbranch refs/heads/main\n\nworktree /r/.claude/worktrees/a\nHEAD bbb\nbranch refs/heads/wt-a\n\nworktree /r/x\nHEAD ccc\ndetached\n';
  assert.deepEqual(W.parseWorktreeList(out), [
    { path: '/r', branch: 'main', isMain: true },
    { path: '/r/.claude/worktrees/a', branch: 'wt-a', isMain: false },
    { path: '/r/x', branch: null, isMain: false },
  ]);
});

test('shared files: between worktrees and with the main branch', () => {
  const r = W.sharedFiles([
    { key: 'a', label: 'is-a', files: ['x.cs', 'y.cs'], mainChanged: ['y.cs'] },
    { key: 'b', label: 'is-b', files: ['x.cs', 'z.cs'], mainChanged: [] },
  ], 'main');
  assert.deepEqual(r.a, [{ file: 'x.cs', with: ['is-b'] }, { file: 'y.cs', with: ['main'] }]);
  assert.deepEqual(r.b, [{ file: 'x.cs', with: ['is-a'] }]);
});

test('landing check: every blocking fact has its own reason', () => {
  const good = { dirty: false, merging: false, mainIsAncestor: true, mainFolderBranch: 'main', mainBranch: 'main' };
  assert.deepEqual(W.landingCheck(good), { ok: true });
  assert.match(W.landingCheck({ ...good, merging: true }).reason, /çakışma/);
  assert.match(W.landingCheck({ ...good, dirty: true }).reason, /commit/);
  assert.match(W.landingCheck({ ...good, mainIsAncestor: false }).reason, /ana dal/);
  assert.match(W.landingCheck({ ...good, mainFolderBranch: 'feature' }).reason, /main/);
});

test('land prompt names the main branch and forbids merging into it', () => {
  const p = W.LAND_PROMPT('trunk');
  assert.match(p, /git merge trunk/);
  assert.match(p, /push yapma/);
});
```

- [ ] **Step 2: Run** `node --test test/worktrees.test.js` — Expected: FAIL (`Cannot find module '../src/main/worktrees'`).
- [ ] **Step 3: Implement** the four functions in `src/main/worktrees.js`. `landingCheck` reasons, in this order of checking: merging → "Ajan çakışmayı çözmeden bitirdi."; dirty → "Worktree'de commit'lenmemiş değişiklik var."; ana klasör başka dalda → "Ana klasör artık <mainBranch> dalında değil."; !mainIsAncestor → "Bu arada ana dal ilerledi; tekrar dene."
- [ ] **Step 4: Run** `npm test` — Expected: all pass.
- [ ] **Step 5: Commit** `git add src/main/worktrees.js test/worktrees.test.js && git commit -m "Add pure helpers for the worktree flow"`

---

### Task 2: git komutları (geçici depoda test)

**Files:**
- Modify: `src/main/git.js:96` (export `run`)
- Modify: `src/main/worktrees.js`
- Test: `test/worktrees.test.js`

**Interfaces:**
- Consumes: `run(cwd, args, opts) -> Promise<string|null>` from `git.js`; Task 1 functions.
- Produces:
  - `repoInfo(dir: string) -> Promise<null | { commonDir: string, mainFolder: string, mainBranch: string|null, worktrees: Array<{ path, branch, ahead, behind, files: string[], mainChanged: string[] }> }>` — `worktrees` ana klasörü içermez. `files` = `diff --name-only <merge-base>..<dal>` ∪ `status --porcelain` yolları; `mainChanged` = `diff --name-only <merge-base>..<ana dal>`; `ahead/behind` = `rev-list --left-right --count <ana dal>...<dal>`.
  - `landingFacts(worktreePath, mainFolder, mainBranch, branch) -> Promise<facts>` (Task 1 `landingCheck` girdisi; `merging` = `rev-parse -q --verify MERGE_HEAD` worktree'de).
  - `fastForward(mainFolder, branch) -> Promise<{ ok: boolean, commits: number, error?: string }>` — `merge --ff-only`; hata metni git'in stderr'i. `run` stderr döndürmüyor: bu fonksiyon `execFile`'ı kendisi çağırır.
  - `unmergedSummary(mainFolder, mainBranch, worktreePath, branch) -> Promise<{ commits: number, dirtyFiles: string[] }>`
  - `removeWorktree(mainFolder, worktreePath, branch, { force: boolean }) -> Promise<{ ok: boolean, error?: string }>` — force değilse `worktree remove` + `branch -d`; force ise `worktree remove --force` + `branch -D`.

- [ ] **Step 1: Write the failing tests** — bir `makeRepo()` yardımcı: geçici klasörde `git init -b main`, `a.txt`, `b.txt` commit, `git worktree add -b wt-a <tmp>/wa`. Testler:

```js
test('repo info: ahead count, changed files and main-side changes', async () => {
  // wa'da a.txt değiştir + commit; ana klasörde b.txt değiştir + commit
  const info = await W.repoInfo(wa);
  assert.equal(info.mainBranch, 'main');
  const wt = info.worktrees[0];
  assert.equal(wt.branch, 'wt-a');
  assert.equal(wt.ahead, 1);
  assert.deepEqual(wt.files, ['a.txt']);
  assert.deepEqual(wt.mainChanged, ['b.txt']);
});

test('fast-forward lands a branch that already contains main, and refuses one that does not', async () => {
  // dal main'i içermiyorken: ok false; wa'da `git merge main` sonrası: ok true, main'in HEAD'i dalın HEAD'i
});

test('fast-forward never touches a dirty main folder file it would overwrite', async () => {
  // ana klasörde a.txt'yi commit'lemeden değiştir → ok false, a.txt içeriği aynen duruyor
});

test('safe removal refuses unmerged work; forced removal deletes it', async () => {
  // wa'da commit edilmiş ama birleşmemiş iş: removeWorktree(force:false).ok === false, klasör duruyor;
  // unmergedSummary.commits === 1; force:true sonrası klasör ve dal yok
});
```

- [ ] **Step 2: Run** `node --test test/worktrees.test.js` — Expected: yeni testler FAIL.
- [ ] **Step 3: Implement** the five functions and `module.exports.run` in `git.js`.
- [ ] **Step 4: Run** `npm test` — Expected: all pass.
- [ ] **Step 5: Commit** `git commit -m "Read worktree state and land branches with fast-forward only"`

---

### Task 3: SessionManager: depo bilgisi ve "ana dala al" durumu

**Files:**
- Modify: `src/main/sessions.js` (constructor, `sendQueued`, `handleEvent` stop dalı, `snapshot`, yeni metotlar)
- Test: `test/features.test.js`

**Interfaces:**
- Consumes: Task 1 ve 2'nin tamamı.
- Produces:
  - Snapshot'ta oturum başına `wt: null | { mainBranch, branch, ahead, behind, changed: number, shared: Array<{file, with}> }` ve `landing: null | { phase: 'agent' | 'blocked', reason?: string }`.
  - `refreshWorktrees() -> Promise<void>` — çalışan oturumların klasörlerinden depoları bulur, `repoInfo` + `sharedFiles` ile `s.wt`'yi doldurur. `gitTimer` her 8 sn'de çağırır ama depo başına en çok 30 sn'de bir hesaplar; `stop` olayında o oturumun deposu hemen yenilenir.
  - `land(id) -> Promise<{ ok: boolean, reason?: string }>` — oturum worktree değilse ya da `mainBranch` null ise hata; `s.pty` yoksa `restart(id)`; `sendOrQueue(id, LAND_PROMPT(mainBranch), { urgent: true })`; `s.landing = { phase: 'agent', itemId, sent: false }`.
  - `landPath(worktreePath) -> Promise<{ ok, id?, reason? }>` — o klasörde yeni oturum (`create({ cwd: worktreePath })`), sonra `land`.
  - `discardWorktree(id|null, worktreePath, { force }) -> Promise<{ ok, error? }>` — oturum varsa `remove(id)`, sonra `removeWorktree`.
  - Olay: `this.emit('notice', text)` başarı ve takılma mesajları için.
- `sendQueued`: gönderilen öğenin id'si `s.landing.itemId` ise `s.landing.sent = true`.
- `stop` olayı: `s.landing && s.landing.sent` ise `_finishLanding(s)`; o fonksiyon `landingFacts` → `landingCheck` → ok ise depo başına bir promise zinciriyle `fastForward`. Başarı: `s.landing = null`, `notice('✓ <ad> ana dala alındı (<n> commit)')`. Takılma: `s.landing = { phase: 'blocked', reason }`, `notice('⚠ <ad>: <reason>')`.

- [ ] **Step 1: Write the failing tests** (`features.test.js`, sahte pty ile, mevcut kuyruk testinin kalıbında):

```js
test('landing: only the stop after the land prompt was typed triggers the check', async () => {
  // m._finishLanding'i sayaçla değiştir; kuyrukta önce 'iş 1', sonra land → ilk stop: sayaç 0;
  // land prompt'u gönderilince sent true; sonraki stop: sayaç 1
});

test('landing on a closed session restarts it first', async () => {
  // s.pty = null; m.restart'ı yakala; land sonrası restart çağrıldı ve kuyrukta land prompt'u var
});
```

- [ ] **Step 2: Run** `npm test` — Expected: yeni testler FAIL.
- [ ] **Step 3: Implement** yukarıdaki metotları; `snapshot()`'a `wt` ve `landing` alanlarını ekle.
- [ ] **Step 4: Run** `npm test` — Expected: all pass.
- [ ] **Step 5: Commit** `git commit -m "Track worktree state per session and land a branch after the agent's turn"`

---

### Task 4: main.js ve preload: IPC ve bildirim kanalı

**Files:**
- Modify: `src/main/main.js` (IPC tablosu ~474, `mgr.on` bloğu ~730)
- Modify: `src/preload.js:4`

**Interfaces:**
- Consumes: Task 3 metotları.
- Produces (renderer `ork.call` adları):
  - `repoView(id) -> { mainFolder, mainBranch, items: Array<{ path, branch, ahead, behind, changed, shared, sessionId|null, sessionName|null, state|null, landing|null, merged: boolean }> } | null` — `merged` = `ahead === 0`.
  - `landWorktree(id)`, `landWorktreePath(path)`, `unmergedSummary(path)`, `discardWorktree(path, force)`.
  - `parallelAgent(id) -> sessionId|null` — `newSession({ cwd: s.cwd, worktree: 'is-' + 4 rastgele harf/rakam })` ile aynı yol.
  - Kanal `notice` (`ALLOWED_EVENTS`'e eklenir): `mgr.on('notice', (text) => send('notice', text))`.

- [ ] **Step 1:** IPC fonksiyonlarını ekle; `notice` kanalını bağla.
- [ ] **Step 2: Run** `npm test` ve `node --check src/main/main.js src/preload.js` — Expected: geçer.
- [ ] **Step 3: Commit** `git commit -m "Expose the worktree flow to the window"`

---

### Task 5: Arayüz

**Files:**
- Create: `src/renderer/worktrees.js` (index.html'de `flow.js`'ten sonra yüklenir)
- Modify: `src/renderer/app.js` (`renderHead`: `if (typeof worktreeHead === 'function') worktreeHead(head, s)`; `sessionRow`: `s.wt && s.wt.shared.length` ise `⚠`; bölme başlığının sağ tık menüsüne "＋ Paralel ajan")
- Modify: `src/renderer/index.html`, `src/renderer/styles.css`

**Interfaces:**
- Consumes: Task 4 IPC adları, snapshot'taki `s.wt` / `s.landing`.
- Produces: `worktreeHead(head, s)`, `openRepoPopover(id, anchor)`.

Görünüm (tasarım §3):
- Başlık: `⎇ <dal> ↑<ahead>` düğmesi (tıklayınca pencere); `s.wt.shared.length` ise turuncu `⚠ <n> ortak dosya` (title: `dosya — kiminle` satırları); `landing.phase === 'agent'` ise `⏳ ana dala alınıyor`; `'blocked'` ise kırmızı `⛔ takıldı` (title: sebep).
- Pencere (mevcut `popover` sınıfı, `modelMenu` kapanma davranışı): başlık `<proje> · ana dal: <ad>` + `[＋ Paralel ajan]`; her worktree satırı: ad, `✏️ n dosya`, `↑ahead`, durum, ortak dosyalar; düğmeler: `[Ana dala al]` (ahead 0 ise pasif; blocked ise "Tekrar dene"), `[Sil]`.
- Sil: `merged` ise doğrudan güvenli silme; değilse pencerede onay satırı: "<n> commit ve <m> commit'lenmemiş dosya kaybolacak. [Evet, sil] [Vazgeç]" → `discardWorktree(path, true)`.
- `ork.on('notice', (text) => toast(text, 6000))`.

- [ ] **Step 1:** Arayüzü yaz.
- [ ] **Step 2: Run** `npm test` ve her değişen renderer dosyası için `node --check`.
- [ ] **Step 3: Elle doğrulama** (geliştirme kopyası, ayrı veri klasörü): `ORKESTRA_DATA=<scratch> npm start` ile geçici bir test deposunda iki worktree oturumu aç; ikisinde aynı dosyayı değiştirt → iki başlıkta ⚠; birinde "Ana dala al" → ✓ bildirimi ve ana klasörde commit; "Sil" → klasör ve dal yok.
- [ ] **Step 4: Commit** `git commit -m "Show worktree state, shared files and the land/remove actions"`

---

### Task 6: Kılavuz ve README

**Files:**
- Modify: `README.md` (Features altına "Parallel agents in worktrees" maddesi; kısayollar tablosu değişmez)
- Modify: `docs/superpowers/specs/2026-12-03-worktree-akisi-design.md` (Kullanım kılavuzu → `.env` kısmının son hâli)

- [ ] **Step 1:** Claude Code'un git'e girmeyen dosyaları worktree'ye kopyalamak için yerleşik bir yolu olup olmadığını resmî belgelerden doğrula (`claude --help` bunu göstermiyor). Varsa kılavuza adımıyla yaz; yoksa "ilk iş olarak `.env`'i ana klasörden kopyala" uyarısı kalır.
- [ ] **Step 2:** README maddesi (İngilizce, mevcut üslupta) ve kılavuz güncellemesi.
- [ ] **Step 3: Commit** `git commit -m "Document the worktree flow"`
