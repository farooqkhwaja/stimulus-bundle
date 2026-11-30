import {Controller} from '@hotwired/stimulus';
import {Dropdown} from 'flowbite';

/* stimulusFetch: 'lazy' */
export default class extends Controller {
    static values = {
        target: String,
        trigger: String,
        placement: String,
        offsetSkidding: {Number, default: 0},
        offsetDistance: {Number, default: 10},
    }
    static targets = ['button', 'content', 'icon']

    connect() {
        let target = document.getElementById(this.targetValue)
        let trigger = document.getElementById(this.triggerValue)
        let childClass = this.childClass(this.targetValue)

        this.ancestorIds().forEach(id => target.classList.add(this.childClass(id)))

        let options = {
            placement: this.placementValue,
            triggerType: 'click',
            offsetSkidding: this.offsetSkiddingValue,
            offsetDistance: this.offsetDistanceValue,
            delay: 300,
            ignoreClickOutsideClass: CSS.escape(childClass),
            onShow: () => {
                target.querySelector('[data-dropdown-autofocus]')?.focus()
                this.rotateIcon(true)
            },
            onHide: () => {
                this.rotateIcon(false)
                document.querySelectorAll(`.${CSS.escape(childClass)}`).forEach(child => {
                    let instance = window.FlowbiteInstances.getInstance('Dropdown', child.id)
                    if (instance?.isVisible()) instance.hide()
                })
            },
        }
        let instanceOptions = {
            id: this.targetValue,
            override: true
        };

        let dropdown = new Dropdown(target, trigger, options, instanceOptions);

        if (target.matches('[data-dropdown-target="content"]')) {
            dropdown._popperInstance.setOptions(popperOptions => ({
                ...popperOptions,
                strategy: 'fixed',
                modifiers: [
                    ...popperOptions.modifiers,
                    {name: 'flip', options: {fallbackPlacements: ['right-start', 'left-start', 'bottom-start', 'bottom-end', 'top-start']}},
                    {name: 'preventOverflow', options: {padding: 8, altAxis: true, tether: true}},
                ]
            }))

            document.body.appendChild(target)
        }
    }

    toggle() {
        if (!this.hasContentTarget) return
        this.contentTarget.hidden = !this.contentTarget.hidden
        this.rotateIcon(!this.contentTarget.hidden)
    }

    ancestorIds() {
        let ids = []
        let element = this.element
        let content

        while ((content = element.closest('[data-dropdown-target="content"]'))) {
            ids.push(content.id)
            element = document.querySelector(`[data-dropdown-target-value="${CSS.escape(content.id)}"]`)
            if (!element) break
        }

        return ids
    }

    childClass(id) {
        return `dropdown-child-of-${id}`
    }

    rotateIcon(open) {
        if (!this.hasIconTarget) return
        this.iconTarget.classList.toggle('rotate-180', open)
    }
}
