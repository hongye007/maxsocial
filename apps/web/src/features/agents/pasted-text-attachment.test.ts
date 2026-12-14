import assert from 'node:assert/strict';
import { agentInputAttachmentMaxBytes, createAgentTextAttachmentInputSchema } from '@maxsocial/shared';

import {
  compressImageFileIfNeeded,
  createPendingFileAttachment,
  createPendingTextAttachment,
  extractClipboardFiles,
  formatAttachmentByteSize,
  getUtf8ByteSize,
  inputAttachmentIssue,
  pastedTextAttachmentThresholdBytes,
  prepareAttachmentFiles,
  shouldConvertPasteToAttachment
} from './pasted-text-attachment.js';

assert.equal(getUtf8ByteSize('abc'), 3);
assert.equal(getUtf8ByteSize('你好'), 6);
assert.equal(shouldConvertPasteToAttachment('a'.repeat(pastedTextAttachmentThresholdBytes - 1)), false);
assert.equal(shouldConvertPasteToAttachment('a'.repeat(pastedTextAttachmentThresholdBytes)), true);

const attachment = createPendingTextAttachment('large source', 1);
assert.equal(attachment.contentType, 'text/plain');
assert.equal(attachment.byteSize, 12);
assert.match(attachment.filename, /^pasted-text-.*-1\.txt$/);
assert.equal(formatAttachmentByteSize(512), '512 B');
assert.equal(formatAttachmentByteSize(64 * 1024), '64 KB');

const fileAttachment=await createPendingFileAttachment(new File(['image'], 'frame.png', {type:'image/png'}),2);
assert.equal(fileAttachment.filename,'frame.png');
assert.equal(fileAttachment.contentType,'image/png');
assert.equal(fileAttachment.byteSize,5);
assert.equal(fileAttachment.contentBase64,'aW1hZ2U=');

const largeScreenshot = new File([new Uint8Array(2 * 1024 * 1024)], 'page.png', {type: 'image/png'});
assert.equal(inputAttachmentIssue(largeScreenshot, true), null);
const largePayload = await createPendingFileAttachment(largeScreenshot, 3);
assert.equal(createAgentTextAttachmentInputSchema.safeParse(largePayload).success, true);
assert.equal(inputAttachmentIssue(new File([new Uint8Array(agentInputAttachmentMaxBytes)], 'limit.png', {type: 'image/png'}), true), null);
assert.match(inputAttachmentIssue(new File([new Uint8Array(agentInputAttachmentMaxBytes + 1)], 'over.png', {type: 'image/png'}), true) ?? '', /20 MB/);
assert.equal(createAgentTextAttachmentInputSchema.safeParse({filename:'bad', contentBase64:'YQ=Z'}).success, false);
assert.equal(createAgentTextAttachmentInputSchema.safeParse({filename:'bad', contentBase64:'YQ='}).success, false);

const unnamedShot = new File([new Uint8Array(64)], '', { type: 'image/png', lastModified: 1700000000000 });
const namedDoc = new File(['hello'], 'notes.txt', { type: 'text/plain', lastModified: 1700000000001 });
const mockClipboard = {
  files: [unnamedShot, namedDoc],
  items: [
    { kind: 'file', getAsFile: () => unnamedShot },
    { kind: 'file', getAsFile: () => namedDoc },
    { kind: 'string', getAsFile: () => null }
  ]
} as unknown as DataTransfer;
const extracted = extractClipboardFiles(mockClipboard);
assert.equal(extracted.length, 2);
assert.match(extracted[0]!.name, /^pasted-.*-1\.png$/);
assert.equal(extracted[1]!.name, 'notes.txt');

// In Node/SSR (no window/document), compressImageFileIfNeeded safely passes files through unchanged
const passThrough = await compressImageFileIfNeeded(largeScreenshot);
assert.equal(passThrough, largeScreenshot);
const prepared = await prepareAttachmentFiles([largeScreenshot, namedDoc]);
assert.equal(prepared.length, 2);
assert.equal(prepared[1], namedDoc);

console.log('pasted text attachment tests passed');
