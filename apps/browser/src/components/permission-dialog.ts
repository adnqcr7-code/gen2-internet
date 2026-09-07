/**
 * Permission dialog: wraps confirmAction with GEN2-flavored presets for
 * publish / mirror / destructive identity actions.
 */

import { confirmAction } from '../permissions.ts';
import { shortId } from '../security.ts';

export function confirmPublish(size: number, signed: boolean): Promise<boolean> {
  return confirmAction({
    title: signed ? 'Publish signed content?' : 'Publish unsigned content?',
    body: signed
      ? `This will store ${size} bytes on the node, publicly fetchable by content id, signed with your identity. Publishing is irreversible while any node keeps a copy.`
      : `This will store ${size} bytes on the node, publicly fetchable by content id, with no author signature. Publishing is irreversible while any node keeps a copy.`,
    confirmLabel: 'Publish',
  });
}

export function confirmMirror(cid: string, origin: string): Promise<boolean> {
  return confirmAction({
    title: 'Mirror from peer?',
    body: `Fetch ${shortId(cid)} from ${origin} and store a local copy? The bytes are hash-verified before they are accepted.`,
    confirmLabel: 'Mirror',
  });
}

export function confirmDeleteIdentity(did: string): Promise<boolean> {
  return confirmAction({
    title: 'Delete this identity?',
    body: `Remove ${shortId(
      did,
    )} from this browser? The private key is deleted locally. Content you already signed stays verifiable — deletion cannot revoke existing signatures.`,
    confirmLabel: 'Delete key',
    danger: true,
  });
}
