import type { WorkItemsSnapshot } from './types'

type Orderable = { id: string; order: number }

/** Makes each item's order index match its position in the list. */
function renumber<T extends Orderable>(items: T[]): T[] {
  return items.map((item, order) => (item.order === order ? item : { ...item, order }))
}

export function renumberWorkItems({ projects, tasks }: WorkItemsSnapshot): WorkItemsSnapshot {
  return { projects: renumber(projects), tasks: renumber(tasks) }
}

/** Restores saved order. Data saved before ordering existed keeps its stored sequence. */
export function sortWorkItems({ projects, tasks }: WorkItemsSnapshot): WorkItemsSnapshot {
  const sort = <T extends Orderable>(items: T[]): T[] =>
    items
      .map((item, index) => ({
        item,
        index,
        order: Number.isInteger(item.order) ? item.order : index,
      }))
      .sort((a, b) => a.order - b.order || a.index - b.index)
      .map(({ item }) => item)
  return renumberWorkItems({ projects: sort(projects), tasks: sort(tasks) })
}

/**
 * Rearranges the listed items among the positions they already occupy, so
 * reordering a filtered list leaves every other item where it was.
 */
function reorderSubset<T extends Orderable>(items: T[], orderedIds: string[]): T[] {
  const byId = new Map(items.map((item) => [item.id, item]))
  const moving = new Set(orderedIds)
  if (moving.size !== orderedIds.length || orderedIds.some((id) => !byId.has(id))) {
    throw new Error('That list has changed. Try reordering again.')
  }
  let next = 0
  return renumber(items.map((item) => (moving.has(item.id) ? byId.get(orderedIds[next++])! : item)))
}

export function reorderProjects(
  data: WorkItemsSnapshot,
  orderedIds: string[],
): WorkItemsSnapshot {
  return { ...data, projects: reorderSubset(data.projects, orderedIds) }
}

export function reorderTasks(data: WorkItemsSnapshot, orderedIds: string[]): WorkItemsSnapshot {
  const projectIds = new Set(
    data.tasks.filter((task) => orderedIds.includes(task.id)).map((task) => task.projectId),
  )
  if (projectIds.size > 1) {
    throw new Error('Tasks can only be reordered within the same project.')
  }
  return { ...data, tasks: reorderSubset(data.tasks, orderedIds) }
}
