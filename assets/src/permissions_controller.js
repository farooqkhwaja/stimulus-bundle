import {Controller} from '@hotwired/stimulus'
import {getComponent} from '@symfony/ux-live-component'

/**
 * A list of permission checkboxes, as on a permission group form. Every target is optional:
 *
 * - search: hides the permissions that do not contain every word typed, in their text or the name of their category
 * - category: a group of permissions, its name in data-name; hidden with its link once the search leaves none of them
 * - permission: a row with a checkbox
 * - toggle: a checkbox in a category that switches the shown permissions of that category; on while they all are
 * - toggleAll: a button that switches every shown permission; its text follows the select and deselect labels
 * - scope: a row that goes with the permissions with the same data-scope
 * - empty: shown once the search leaves no permission
 * - sidebar and link: links to the categories (href="#" + the category id); the one in view is aria-current="page"
 *
 * A disabled checkbox (a default permission) is left alone by the toggles.
 */
/* stimulusFetch: 'lazy' */
export default class extends Controller {
    static targets = ['search', 'sidebar', 'link', 'category', 'toggle', 'toggleAll', 'permission', 'scope', 'empty']
    static values = {
        selectLabel: {type: String, default: 'Select all'},
        deselectLabel: {type: String, default: 'Deselect all'},
    }

    async connect() {
        this.filter = this.filter.bind(this)
        this.scheduleHighlight = this.scheduleHighlight.bind(this)
        this.release = this.release.bind(this)

        // Capturing on the document also catches the scroll of a modal, which does not bubble
        document.addEventListener('scroll', this.scheduleHighlight, {capture: true, passive: true})
        this.manualScrollEvents = ['wheel', 'touchmove', 'keydown']
        this.manualScrollEvents.forEach((type) => document.addEventListener(type, this.release, {passive: true}))
        // In a modal the controller connects while it is still hidden, without positions to compare
        this.resizeObserver = new ResizeObserver(this.scheduleHighlight)
        this.resizeObserver.observe(this.element)

        // The browser can restore the search and the toggles on a history visit
        this.filter()

        // A live re-render renders the select all toggles from all permissions, also the ones the search hides
        const live = this.element.closest('[data-controller~="live"]')
        if (live) {
            this.component = await getComponent(live)
            this.component.on('render:finished', this.filter)
        }
    }

    disconnect() {
        document.removeEventListener('scroll', this.scheduleHighlight, {capture: true})
        this.manualScrollEvents.forEach((type) => document.removeEventListener(type, this.release))
        this.resizeObserver.disconnect()
        cancelAnimationFrame(this.frame)
        this.component?.off('render:finished', this.filter)
    }

    filter() {
        const terms = (this.hasSearchTarget ? this.searchTarget.value : '').toLowerCase().split(/\s+/).filter(Boolean)

        this.permissionTargets.forEach((permission) => {
            const text = `${this.category(permission)?.dataset.name ?? ''} ${permission.textContent}`.toLowerCase()
            permission.classList.toggle('hidden', !terms.every((term) => text.includes(term)))
        })
        this.categoryTargets.forEach((category) => {
            const empty = this.permissions(category).every((permission) => this.isHidden(permission))
            category.classList.toggle('hidden', empty)
            this.link(category)?.classList.toggle('hidden', empty)
        })
        // A scope goes with the permissions it limits
        this.scopeTargets.forEach((scope) => {
            const permissions = this.permissionTargets.filter((permission) => permission.dataset.scope === scope.dataset.scope)
            scope.classList.toggle('hidden', permissions.every((permission) => this.isHidden(permission)))
        })
        if (this.hasEmptyTarget) {
            this.emptyTarget.classList.toggle('hidden', this.permissionTargets.some((permission) => !this.isHidden(permission)))
        }

        this.refresh()
        this.highlight()
    }

    // Select all only applies to the permissions the search shows
    toggleCategory(event) {
        const toggle = event.currentTarget
        this.check(this.checkboxes(this.category(toggle)), toggle.checked)
        this.refresh()
    }

    toggleAll() {
        const checkboxes = this.checkboxes()
        this.check(checkboxes, !checkboxes.every((checkbox) => checkbox.checked))
        this.refresh()
    }

    refresh() {
        this.toggleTargets.forEach((toggle) => {
            const checkboxes = this.checkboxes(this.category(toggle))
            toggle.checked = checkboxes.length > 0 && checkboxes.every((checkbox) => checkbox.checked)
        })
        if (this.hasToggleAllTarget) {
            const checkboxes = this.checkboxes()
            const all = checkboxes.length > 0 && checkboxes.every((checkbox) => checkbox.checked)
            this.toggleAllTarget.textContent = all ? this.deselectLabelValue : this.selectLabelValue
        }
    }

    // A short last category never scrolls up to the sidebar, so a clicked category stays active until the user scrolls
    scrollTo(event) {
        this.clicked = this.categoryTargets.find((category) => this.link(category) === event.currentTarget)
        this.clicked?.scrollIntoView({behavior: 'smooth'})
        this.highlight()
    }

    // Scrolling by hand (wheel, touch, keyboard), unlike the smooth scroll to a clicked category
    release() {
        if (this.clicked) {
            this.clicked = null
            this.scheduleHighlight()
        }
    }

    scheduleHighlight() {
        cancelAnimationFrame(this.frame)
        this.frame = requestAnimationFrame(() => this.highlight())
    }

    // The active category is the last one that scrolled up to the sticky sidebar
    highlight() {
        if (!this.hasSidebarTarget) {
            return
        }

        const top = this.sidebarTarget.getBoundingClientRect().top + 1
        const categories = this.categoryTargets.filter((category) => !this.isHidden(category))
        const clicked = categories.includes(this.clicked) ? this.clicked : null
        const active = clicked ?? categories.findLast((category) => category.getBoundingClientRect().top <= top) ?? categories[0]

        this.categoryTargets.forEach((category) => {
            const link = this.link(category)
            if (category === active) {
                link?.setAttribute('aria-current', 'page')
            } else {
                link?.removeAttribute('aria-current')
            }
        })
    }

    // The live component picks the change up from the input event, the same way as from a click
    check(checkboxes, checked) {
        checkboxes
            .filter((checkbox) => checkbox.checked !== checked)
            .forEach((checkbox) => {
                checkbox.checked = checked
                checkbox.dispatchEvent(new Event('input', {bubbles: true}))
            })
    }

    category(element) {
        return this.categoryTargets.find((category) => category.contains(element))
    }

    link(category) {
        return this.linkTargets.find((link) => link.getAttribute('href') === `#${category.id}`)
    }

    // Without a category: all permissions
    permissions(category) {
        return this.permissionTargets.filter((permission) => !category || category.contains(permission))
    }

    // The shown permissions a toggle switches: a default permission is disabled and stays as it is
    checkboxes(category) {
        return this.permissions(category)
            .filter((permission) => !this.isHidden(permission))
            .map((permission) => permission.querySelector('input[type="checkbox"]'))
            .filter((checkbox) => !checkbox.disabled)
    }

    isHidden(element) {
        return element.classList.contains('hidden')
    }
}
