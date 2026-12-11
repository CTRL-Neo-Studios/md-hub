import type { DriveItem } from '#layers/drive/shared/utils/drive'
import { DriveConfirmModal, DriveMoveModal, DriveNameModal, DriveShareModal } from '#components'

/** What the node tables' menus do, prompting through modals; `done` reloads the list afterwards. */
export function useDriveActions(done: () => unknown) {
	const { base, call } = useDrive()
	const overlay = useOverlay()
	const nameModal = overlay.create(DriveNameModal)
	const moveModal = overlay.create(DriveMoveModal)
	const shareModal = overlay.create(DriveShareModal)
	const confirmModal = overlay.create(DriveConfirmModal)

	async function after(result: Promise<unknown>) {
		await result
		await done()
	}

	return {
		async rename(node: DriveItem) {
			const name = await nameModal.open({ title: `Rename ${node.name}`, action: 'Rename', initial: node.name }).result
			if (name && name !== node.name) await after(call(`/nodes/${node.id}`, { method: 'PATCH', body: { name } }))
		},
		async move(node: DriveItem) {
			const parentId = await moveModal.open({ base: base.value, node }).result
			if (parentId !== false) await after(call(`/nodes/${node.id}`, { method: 'PATCH', body: { parentId } }))
		},
		async share(node: DriveItem) {
			await shareModal.open({ node }).result
		},
		trash: (node: DriveItem) => after(call(`/nodes/${node.id}/trash`, { method: 'POST' })),
		restore: (node: DriveItem) => after(call(`/nodes/${node.id}/restore`, { method: 'POST' })),
		async delete(node: DriveItem) {
			const sure = await confirmModal.open({
				title: `Delete ${node.name} forever?`,
				description: node.kind === 'folder' ? 'Everything inside it is deleted too. This cannot be undone.' : 'This cannot be undone.',
				action: 'Delete forever',
			}).result
			if (sure) await after(call(`/nodes/${node.id}`, { method: 'DELETE' }))
		},
	}
}
