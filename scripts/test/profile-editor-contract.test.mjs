import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const app = readFileSync(resolve('script.js'), 'utf8');
const styles = readFileSync(resolve('style.css'), 'utf8');
const api = readFileSync(resolve('supabase/functions/app-api/index.ts'), 'utf8');

function between(source, start, end) {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.ok(startIndex >= 0 && endIndex > startIndex, `expected source block: ${start}`);
  return source.slice(startIndex, endIndex);
}

test('the internal profile displays its current avatar in a circular frame', () => {
  assert.match(app, /avatar\(target\.avatar, name, 'profile-main-avatar'\)/);
  assert.match(app, /avatar: currentAccountAvatar\(\)/);
  assert.match(styles, /\.profile-main-avatar\s*\{[^}]*border-radius:50%/);
});

test('the profile editor offers a phone image picker and a circular crop preview', () => {
  const markup = between(app, 'function profileAvatarEditorMarkup()', 'function profileCoverEditorMarkup()');
  assert.match(markup, /id="profile-avatar-input" accept="image\/jpeg,image\/png,image\/webp,image\/gif,image\/avif"/);
  assert.match(markup, /data-action="profile-avatar-choose"/);
  assert.match(markup, /id="profile-avatar-preview"/);
  assert.match(markup, /id="profile-avatar-zoom"/);
  assert.match(markup, /الإطار الدائري/);
  assert.match(styles, /\.profile-avatar-preview\s*\{[^}]*border-radius:50%/);
  assert.match(styles, /\.profile-avatar-preview\s*> img\.profile-avatar-crop-image\s*\{[^}]*object-fit:fill/);
});

test('avatar cropping supports pan and zoom and produces a centered square image', () => {
  const crop = between(app, 'async function createProfileAvatarBlob(draft)', 'async function createProfileCoverBlob(draft)');
  const select = between(app, 'function selectProfileAvatarFile(file)', 'function selectProfileCoverFile(file)');
  assert.match(crop, /Math\.min\(image\.naturalWidth, image\.naturalHeight\) \/ zoom/);
  assert.match(crop, /canvas\.width = 640;\s*canvas\.height = 640/);
  assert.match(crop, /canvas\.toBlob\([\s\S]*?'image\/png'/);
  assert.match(select, /PROFILE_AVATAR_IMAGE_TYPES\.has\(contentType\)/);
  assert.match(select, /PROFILE_AVATAR_MAX_BYTES/);
  assert.match(select, /URL\.createObjectURL\(file\)/);
  assert.match(app, /state\.profileAvatarDrag\s*=\s*\{/);
  assert.match(app, /updateProfileAvatarPreview\(\)/);
  assert.match(app, /target\.id === 'profile-avatar-zoom'/);
});

test('avatar uploads use the existing media service and updateUserProfile binding', () => {
  const save = between(app, "} else if (form.dataset.form === 'edit-profile') {", "} else if (form.dataset.form === 'review') {");
  assert.match(save, /uploadMediaFile\(file, 'profile-avatar'\)/);
  assert.match(save, /avatarMediaId === undefined \? \{\} : \{ avatarMediaId \}/);
  assert.match(save, /savedProfile\?\.avatarMediaId !== avatarMediaId/);
  assert.match(save, /resolveMediaUrl\(state\.profileAvatarMediaId\)/);
  assert.match(api, /\[avatarMediaId, 'profile-avatar', 'avatar_media_id'\]/);
  assert.match(api, /avatarMediaId: saved\.avatar_media_id \|\| ''/);
});

test('editing the avatar keeps the existing name, bio, and cover editor flow', () => {
  const modal = between(app, "} else if (type === 'edit-profile') {", "} else if (type === 'create-review') {");
  assert.match(modal, /profileAvatarEditorMarkup\(\)/);
  assert.match(modal, /name="displayName"/);
  assert.match(modal, /name="bio"/);
  assert.match(modal, /profileCoverEditorMarkup\(\)/);
  const save = between(app, "} else if (form.dataset.form === 'edit-profile') {", "} else if (form.dataset.form === 'review') {");
  assert.match(save, /uploadMediaFile\(file, 'profile-cover'\)/);
  assert.match(save, /\.\.\.\(coverMediaId === undefined \? \{\} : \{ coverMediaId \}\)/);
});
