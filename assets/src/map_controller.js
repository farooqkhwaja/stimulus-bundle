import {Controller} from '@hotwired/stimulus'
import {visit} from '@hotwired/turbo'
import * as leaflet from 'leaflet'

/* stimulusFetch: 'lazy' */
export default class extends Controller {
    static targets = ['icon', 'cluster', 'popup', 'attribution']
    static values = {
        markers: {type: Array, default: []},
        center: {type: Array, default: [50.8387917, 4.3630185]},
        zoom: {type: Number, default: 16},
        minZoom: {type: Number, default: 2},
        maxZoom: {type: Number, default: 18},
        fitMaxZoom: {type: Number, default: 16},
        fitMarkers: {type: Boolean, default: true},
        locateZoom: {type: Number, default: 0},
        tileUrl: {type: String, default: 'https://tiles.stadiamaps.com/tiles/outdoors/{z}/{x}/{y}{r}.png'},
        styleUrl: String,
        darkStyleUrl: String,
        workerUrl: {type: String, default: '/build/maplibre-gl/maplibre-gl-worker.mjs'},
        attribution: {type: String, default: '© Stadia Maps © OpenMapTiles © OpenStreetMap'},
        markerClick: {type: String, default: 'visit'}, // 'visit' | 'popup' | 'none'
        clusterRadius: {type: Number, default: 0},
        clusterMinSize: {type: Number, default: 28},
        clusterMaxSize: {type: Number, default: 64},
        overlapRadius: {type: Number, default: 12},
    }

    connect() {
        this.map = leaflet.map(this.element, {
            minZoom: this.minZoomValue,
            maxZoom: this.maxZoomValue,
            worldCopyJump: true,
        })
        this.map.attributionControl.setPrefix(false)

        if (this.hasStyleUrlValue) {
            this.addVectorLayer()
        } else {
            this.tileLayer().addTo(this.map)
        }

        this.layers = leaflet.layerGroup().addTo(this.map)
        this.map.on('zoomend', () => this.render())
        this.map.on('click', () => this.collapse())
        this.markersValueChanged()

        if (this.locateZoomValue > 0) {
            this.locate()
        }
    }

    disconnect() {
        if (this.boundThemeChanged) {
            document.removeEventListener('theme:changed', this.boundThemeChanged)
        }

        this.map?.remove()
        this.map = null
    }

    // Asks the browser for the viewer's position; when it is refused or unknown, the map keeps fitting the markers
    locate() {
        this.map.on('locationfound', event => {
            this.userLocation = event.latlng
            this.fit()
        })
        this.map.locate({setView: false})
    }

    // Without a style: raster tiles from tile-url, Stadia Maps "outdoors" by default
    tileLayer() {
        return leaflet.tileLayer(this.tileUrlValue, {
            attribution: this.attribution(),
            maxZoom: this.maxZoomValue,
        })
    }

    // With a style: a MapLibre vector map under the Leaflet markers. MapLibre is only downloaded by maps that use it
    async addVectorLayer() {
        const [{setWorkerUrl}, {maplibreGL}] = await Promise.all([
            import('maplibre-gl'),
            import('@maplibre/maplibre-gl-leaflet'),
            import('maplibre-gl/dist/maplibre-gl.css'),
        ])
        if (!this.map) return

        // A bundler moves MapLibre away from its worker file, so the project serves that file, by default under /build
        setWorkerUrl(new URL(this.workerUrlValue, document.baseURI).href)

        // No label fade: a theme swap repaints the map in one go, like the rest of the page
        this.vectorLayer = maplibreGL({
            style: this.styleUrl(),
            fadeDuration: 0,
            attributionControl: {customAttribution: this.attribution()},
        })
        this.vectorLayer.addTo(this.map)

        if (this.hasDarkStyleUrlValue) {
            this.boundThemeChanged = this.themeChanged.bind(this)
            document.addEventListener('theme:changed', this.boundThemeChanged)
        }
    }

    // The theme controller toggles .dark on <html> and dispatches theme:changed
    themeChanged() {
        this.vectorLayer?.getMaplibreMap()?.setStyle(this.styleUrl())
    }

    styleUrl() {
        let url = this.styleUrlValue
        if (this.hasDarkStyleUrlValue && document.documentElement.classList.contains('dark')) {
            url = this.darkStyleUrlValue
        }

        return new URL(url, document.baseURI).href
    }

    // Stimulus also calls this before connect(), when there is no map yet
    markersValueChanged() {
        if (!this.map) return

        this.fit()
        this.render()
    }

    // Draws the markers, merging the ones that lie close together at the current zoom level into one cluster
    render() {
        if (!this.map) return

        this.spiderfied = false
        this.layers.clearLayers()
        this.clusters().forEach(markers => {
            if (markers.length === 1) {
                this.addMarker(markers[0])

                return
            }

            this.addCluster(markers)
        })
    }

    // Groups the markers whose pixels lie within cluster-radius of a group's first marker. At the highest zoom level only markers that still cover each other stay together
    clusters() {
        const markers = this.validMarkers
        const zoom = this.map.getZoom()
        if (this.clusterRadiusValue <= 0) {
            return markers.map(marker => [marker])
        }

        const radius = zoom >= this.map.getMaxZoom() ? this.overlapRadiusValue : this.clusterRadiusValue
        const cells = new Map()
        const groups = []
        markers.forEach(marker => {
            const point = this.map.project([marker.lat, marker.lng], zoom)
            const cellX = Math.floor(point.x / radius)
            const cellY = Math.floor(point.y / radius)

            const group = this.nearestGroup(cells, cellX, cellY, point, radius)
            if (group) {
                group.markers.push(marker)

                return
            }

            const created = {point, markers: [marker]}
            groups.push(created)
            const key = `${cellX}:${cellY}`
            cells.set(key, [...(cells.get(key) ?? []), created])
        })

        return groups.map(group => group.markers)
    }

    nearestGroup(cells, cellX, cellY, point, radius) {
        let nearest = null
        let nearestDistance = radius
        for (let x = cellX - 1; x <= cellX + 1; x++) {
            for (let y = cellY - 1; y <= cellY + 1; y++) {
                (cells.get(`${x}:${y}`) ?? []).forEach(group => {
                    const distance = group.point.distanceTo(point)
                    if (distance > nearestDistance) return

                    nearest = group
                    nearestDistance = distance
                })
            }
        }

        return nearest
    }

    // A cluster sits on the average position of its markers and grows with the number of markers in it; a click zooms in until it splits
    addCluster(markers) {
        const lat = markers.reduce((sum, marker) => sum + parseFloat(marker.lat), 0) / markers.length
        const lng = markers.reduce((sum, marker) => sum + parseFloat(marker.lng), 0) / markers.length
        const size = Math.round(Math.min(this.clusterMaxSizeValue, this.clusterMinSizeValue + Math.log2(markers.length) * 6))

        const layer = leaflet.marker([lat, lng], {
            icon: leaflet.divIcon({className: '', html: this.clusterNode(markers.length, size), iconSize: [size, size]}),
            zIndexOffset: markers.length,
        }).addTo(this.layers)

        // Leaflet does not pass a marker click on to the map, so it does not fold the fan back right away
        layer.on('click', () => {
            if (this.splitsAtMaxZoom(markers)) {
                this.zoomToCluster(markers)

                return
            }

            this.spiderfy(layer, markers)
        })
    }

    // False when the markers still cover each other at the highest zoom level, e.g. several markers on one address
    splitsAtMaxZoom(markers) {
        const maxZoom = this.map.getMaxZoom()
        const points = markers.map(marker => this.map.project([marker.lat, marker.lng], maxZoom))

        return points.some(point => point.distanceTo(points[0]) > this.overlapRadiusValue)
    }

    // Fans the markers of a cluster out in a circle around it, each on a leg to the cluster's position, until the zoom changes or the map is clicked
    spiderfy(layer, markers) {
        this.collapse()

        const center = layer.getLatLng()
        const zoom = this.map.getZoom()
        const centerPoint = this.map.project(center, zoom)
        // About 28px between neighbouring markers on the circle, never closer than 36px to the middle
        const radius = Math.max(36, (markers.length * 28) / (2 * Math.PI))

        this.layers.removeLayer(layer)
        this.spiderfied = true
        markers.forEach((marker, index) => {
            const angle = (2 * Math.PI * index) / markers.length - Math.PI / 2
            const point = centerPoint.add([Math.cos(angle) * radius, Math.sin(angle) * radius])
            const latLng = this.map.unproject(point, zoom)

            leaflet.polyline([center, latLng], {className: 'map-spider-leg', color: '#6b7280', weight: 1.5, opacity: 0.8, interactive: false}).addTo(this.layers)
            this.addMarker(marker, latLng)
        })
    }

    // Folds a fanned out cluster back
    collapse() {
        if (!this.spiderfied) return

        this.render()
    }

    zoomToCluster(markers) {
        const bounds = leaflet.latLngBounds(markers.map(marker => [marker.lat, marker.lng]))
        const zoom = Math.min(this.map.getBoundsZoom(bounds.pad(0.2)), this.map.getMaxZoom())
        if (zoom > this.map.getZoom()) {
            this.map.flyToBounds(bounds.pad(0.2), {maxZoom: zoom, duration: 0.5})

            return
        }

        // The markers lie too close to tell apart at the zoom that fits them: zoom in two levels on their middle
        this.map.flyTo(bounds.getCenter(), Math.min(this.map.getZoom() + 2, this.map.getMaxZoom()), {duration: 0.5})
    }

    // The cluster is a clone of the cluster <template>, its [data-map-cluster-count] (or the root) gets the count as text
    clusterNode(count, size) {
        const template = this.hasClusterTarget ? this.clusterTarget.content.firstElementChild : null
        const node = template ? template.cloneNode(true) : this.defaultClusterNode()
        const countNode = node.querySelector('[data-map-cluster-count]') ?? node
        countNode.textContent = count
        node.style.width = `${size}px`
        node.style.height = `${size}px`

        return node
    }

    defaultClusterNode() {
        const node = document.createElement('span')
        Object.assign(node.style, {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: '9999px',
            border: '2px solid #fff',
            background: '#3388ff',
            color: '#fff',
            font: '600 12px sans-serif',
        })

        return node
    }

    // Call after the map was hidden or resized, Leaflet cannot detect that itself
    invalidateSize() {
        if (!this.map) return

        this.map.invalidateSize()
        this.fit()
    }

    get validMarkers() {
        return this.markersValue.filter(marker => Number.isFinite(parseFloat(marker.lat)) && Number.isFinite(parseFloat(marker.lng)))
    }

    fit() {
        if (this.userLocation) {
            this.map.setView(this.userLocation, this.locateZoomValue)

            return
        }

        const markers = this.validMarkers
        if (markers.length && this.fitMarkersValue) {
            this.map.fitBounds(markers.map(marker => [marker.lat, marker.lng]), {maxZoom: this.fitMaxZoomValue})
        } else {
            this.map.setView(this.centerValue, this.zoomValue)
        }
    }

    // A fanned out marker is drawn at latLng instead of its own position
    addMarker(marker, latLng = [marker.lat, marker.lng]) {
        const layer = this.markerLayer(marker, latLng).addTo(this.layers)

        if (marker.name || this.hasPopupTarget) {
            layer.bindPopup(this.popup(marker))
        }
        // In 'popup' mode Leaflet opens the popup on click, otherwise it follows the mouse
        if (this.markerClickValue !== 'popup') {
            layer.on('mouseover', () => layer.openPopup())
            layer.on('mouseout', () => layer.closePopup())
        }
        layer.on('click', event => this.markerClicked(marker, event.originalEvent))

        if (marker.radius > 0) {
            leaflet.circle([marker.lat, marker.lng], {radius: marker.radius, fillOpacity: 0.2}).addTo(this.layers)
        }
    }

    // The icon is a clone of an icon <template>: the one named by marker.icon, or the first one
    markerLayer(marker, latLng) {
        const template = this.iconTargets.find(icon => icon.dataset.mapIcon === marker.icon) ?? this.iconTargets[0]
        const node = template?.content.firstElementChild?.cloneNode(true)
        if (!node) {
            return leaflet.circleMarker(latLng)
        }

        if (marker.color) {
            node.style.color = marker.color
        }

        return leaflet.marker(latLng, {icon: leaflet.divIcon({className: '', html: node})})
    }

    // Leaflet parses a popup string as HTML, so it only ever gets a node with text in it
    popup(marker) {
        if (!this.hasPopupTarget) {
            const node = document.createElement('span')
            node.textContent = marker.name

            return node
        }

        const node = this.popupTarget.content.firstElementChild.cloneNode(true)
        node.querySelectorAll('[data-map-field]').forEach(field => {
            field.textContent = marker[field.dataset.mapField] ?? ''
        })

        return node
    }

    markerClicked(marker, event) {
        const clicked = this.dispatch('marker-click', {detail: {marker}, cancelable: true})
        if (clicked.defaultPrevented || this.markerClickValue !== 'visit' || !marker.url) return

        const url = new URL(marker.url, document.baseURI)
        if (!['http:', 'https:'].includes(url.protocol)) return

        if (event?.metaKey || event?.ctrlKey) {
            window.open(url, '_blank')
        } else {
            visit(url)
        }
    }

    // Leaflet renders the attribution as HTML: links come from a Twig-rendered <template>, the value stays text
    attribution() {
        if (this.hasAttributionTarget) {
            return this.attributionTarget.innerHTML.trim()
        }

        const node = document.createElement('span')
        node.textContent = this.attributionValue

        return node.innerHTML
    }
}
