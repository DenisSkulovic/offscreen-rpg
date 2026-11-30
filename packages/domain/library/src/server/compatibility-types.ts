import type { RevisionRef as DocumentRevisionRef } from '@offscreen/document-versioning';
import type {
  AttachmentSetRef,
  BodyRef,
  RevisionRef as LibraryRevisionRef,
} from '../contracts/identity.js';

const _documentToLibrary: LibraryRevisionRef = {} as DocumentRevisionRef;
const _libraryToDocument: DocumentRevisionRef = {} as LibraryRevisionRef;

type TypesDoNotExtend<A, B> = [A] extends [B] ? false : true;

type AssertTrue<T extends true> = T;

type _attachmentSetIsNotBodyRef = AssertTrue<TypesDoNotExtend<AttachmentSetRef, BodyRef>>;
type _bodyRefIsNotAttachmentSet = AssertTrue<TypesDoNotExtend<BodyRef, AttachmentSetRef>>;

const _attachmentBodyIncompatibility: [_attachmentSetIsNotBodyRef, _bodyRefIsNotAttachmentSet] = [
  true,
  true,
];

void _documentToLibrary;
void _libraryToDocument;
void _attachmentBodyIncompatibility;