import {Controller} from '@hotwired/stimulus'

/**
 * A list of permission checkboxes, as on a permission group or a user form. Every part is optional:
 *
 * - search: typing hides the permissions whose name and description do not contain the text
 * - toggle: a button that switches every free permission on, or off again once they all are; its text follows
 * - groups: a (multiple) select of permission groups, each option with its permissions as JSON in
 *   data-permissions; the permissions of the chosen groups are switched on and locked, and freed again when
 *   their last group is taken away
 * - clear: a button that switches every free permission off and empties the groups
 *
 * A checkbox that is disabled when the page loads and is not given by a chosen group is a default permission:
 * it is never changed. Only free permissions (not default, not locked by a group) are switched by toggle and clear.
 */
/* stimulusFetch: 'lazy' */
export default class extends Controller {
    static targets = ['search', 'permission', 'toggle', 'groups', 'clear']
    static values = {
        selectLabel: {type: String, default: 'Select all'},
        deselectLabel: {type: String, default: 'Deselect all'},
        delay: {type: Number, default: 300},
    }
    static classes = ['locked']

    initialize() {
        // Default permissions never change; locked ones are only on because of a chosen group
        this.defaults = new WeakSet()
        this.locked = new WeakSet()
    }

    connect() {
        // What the groups chosen on load give is locked; any other disabled checkbox is a default permission
        const given = this.groupPermissions()
        this.checkboxes().forEach((checkbox) => {
            if (checkbox.disabled && !given.has(checkbox.value)) {
                this.defaults.add(checkbox)
            }
        })
        this.lockGroups()
        this.update()
    }

    disconnect() {
        clearTimeout(this.timer)
    }

    /** On input of the search field; waits until typing pauses */
    filter() {
        clearTimeout(this.timer)
        this.timer = setTimeout(() => this.applyFilter(), this.delayValue)
    }

    applyFilter() {
        const search = this.searchTarget.value.trim().toLowerCase()

        this.rows().forEach((row) => {
            const text = [row.dataset.permission, row.dataset.description, row.textContent].join(' ').toLowerCase()
            row.hidden = '' !== search && !text.includes(search)
        })
    }

    /** Every free permission on, or off again once they all are */
    toggleAll() {
        const free = this.freeCheckboxes()
        const on = !free.every((checkbox) => checkbox.checked)
        free.forEach((checkbox) => {
            checkbox.checked = on
        })
        this.update()
    }

    /** Every free permission off and no group chosen any more */
    clear() {
        this.freeCheckboxes().forEach((checkbox) => {
            checkbox.checked = false
        })
        if (this.hasGroupsTarget) {
            const select = this.groupsTarget
            if (select.tomselect) {
                select.tomselect.clear(true)
            } else {
                [...select.options].forEach((option) => {
                    option.selected = false
                })
            }
        }
        this.lockGroups()
        this.update()
    }

    /** On change of the groups select */
    groupsChanged() {
        this.lockGroups()
        this.update()
    }

    /** The text of the toggle: Select all, or Deselect all once every free permission is on */
    update() {
        if (!this.hasToggleTarget) {
            return
        }
        const free = this.freeCheckboxes()
        const all = 0 < free.length && free.every((checkbox) => checkbox.checked)
        this.toggleTarget.textContent = all ? this.deselectLabelValue : this.selectLabelValue
    }

    lockGroups() {
        if (!this.hasGroupsTarget) {
            return
        }
        const given = this.groupPermissions()

        this.checkboxes().forEach((checkbox) => {
            if (this.defaults.has(checkbox)) {
                return
            }
            if (given.has(checkbox.value)) {
                checkbox.checked = true
                checkbox.disabled = true
                this.locked.add(checkbox)
                this.markLocked(checkbox, true)
            } else if (this.locked.has(checkbox)) {
                // Freed: it was only on because of a group
                checkbox.checked = false
                checkbox.disabled = false
                this.locked.delete(checkbox)
                this.markLocked(checkbox, false)
            }
        })
    }

    markLocked(checkbox, locked) {
        if (!this.hasLockedClass) {
            return
        }
        const target = this.permissionTargets.find((row) => row.contains(checkbox)) ?? checkbox.parentElement
        target?.classList.toggle(...this.lockedClasses, locked)
    }

    /** The permissions of the chosen groups */
    groupPermissions() {
        const permissions = new Set()
        if (!this.hasGroupsTarget) {
            return permissions
        }
        [...this.groupsTarget.selectedOptions].forEach((option) => {
            try {
                JSON.parse(option.dataset.permissions ?? '[]').forEach((permission) => permissions.add(permission))
            } catch {
                // An option without valid permissions gives none
            }
        })

        return permissions
    }

    /** The permission rows, or else the parent of every checkbox */
    rows() {
        return this.hasPermissionTarget ? this.permissionTargets : this.checkboxes().map((checkbox) => checkbox.parentElement)
    }

    checkboxes() {
        const scope = this.hasPermissionTarget ? this.permissionTargets : [this.element]

        return scope.flatMap((element) => [...element.querySelectorAll('input[type="checkbox"]')])
    }

    freeCheckboxes() {
        return this.checkboxes().filter((checkbox) => !checkbox.disabled)
    }
}
