import type { AnnotationComment } from './schema'

export interface CommentNode {
  comment: AnnotationComment
  depth: number
  children: CommentNode[]
}

function byTimeThenId(left: AnnotationComment, right: AnnotationComment) {
  if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? -1 : 1
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0
}

export function buildCommentTree(comments: readonly AnnotationComment[]): CommentNode[] {
  const children = new Map<string | null, AnnotationComment[]>()
  comments.forEach((comment) => {
    const list = children.get(comment.parentId) ?? []
    list.push(comment)
    children.set(comment.parentId, list)
  })
  const build = (parentId: string | null, depth: number): CommentNode[] => (
    [...(children.get(parentId) ?? [])].sort(byTimeThenId).map((comment) => ({
      comment,
      depth,
      children: build(comment.id, depth + 1),
    }))
  )
  return build(null, 0)
}

export function flattenCommentTree(nodes: readonly CommentNode[]): CommentNode[] {
  return nodes.flatMap((node) => [node, ...flattenCommentTree(node.children)])
}

export function newId(prefix: string) {
  const random = globalThis.crypto?.randomUUID?.().replaceAll('-', '').slice(0, 12)
    ?? Math.random().toString(16).slice(2, 14)
  return `${prefix}-${random}`
}

export function nowIso() {
  return new Date().toISOString()
}
