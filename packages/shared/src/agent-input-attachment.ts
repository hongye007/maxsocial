/** Non-video chat attachments; video uses its separate binary upload limit. */
export const agentInputAttachmentMaxBytes = 20 * 1024 * 1024;
export const agentInputAttachmentMaxBase64Length = 4 * Math.ceil(agentInputAttachmentMaxBytes / 3);
// Leave room for base64 expansion and metadata on the attachment endpoint only.
export const agentInputAttachmentJsonMaxBytes = 32 * 1024 * 1024;
