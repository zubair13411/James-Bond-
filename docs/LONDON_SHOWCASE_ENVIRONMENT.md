# London Showcase Environment

The London showcase is an additive, procedural scene layer mounted by AtlasEngine when the active chunk is a London / Westminster district.

## Included in this pass

- Elizabeth Tower silhouette with four clock faces, markers, roof pinnacles and spire.
- Palace of Westminster facade rhythm, repeated windows, stone bays, roofline and end towers.
- Westminster Abbey silhouette with nave, buttresses and towers.
- London Eye with rotating wheel, spokes and 32 passenger capsules.
- Nelson's Column with a statue silhouette and four bronze lion figures.
- National Gallery facade and colonnade.
- A broad Thames surface ribbon and two animated river passenger boats.
- A red double-decker bus that follows a nearby drivable OSM road polyline when one is present.
- A small cafe terrace with canopy, tables and chairs.

## Coordinate and rendering notes

Landmark anchors are geographic WGS84 positions projected through the existing Great Britain / British National Grid floating-origin transform. The models are generated from Three.js geometry and PBR materials; they are not photogrammetry, surveyed architectural models, or imported scans. The bus route is selected from the active chunk's available drivable road lines, so it is not guaranteed to appear in every London chunk.

This is a central-London vertical-slice improvement, not full Greater London coverage. The current eight OSM districts, on-demand sector loading, and previously documented national PMTiles limitations remain unchanged. The new props are visual-only and do not add building collision meshes, mission logic, real TfL schedules, passenger simulation, or actual ferry navigation.

## Verification

The unit tests cover London-only activation, presence of the landmark / river / transport objects, and movement of the wheel, boats, and bus. CI type-check, unit-test and production-build results must be inspected after the pull request is opened. A successful build does not replace real-browser GPU visual QA.
