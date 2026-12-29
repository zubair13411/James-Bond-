# Photogrammetry and real-interior data source audit

**Audit date:** 2026-12-29  
**Purpose:** Identify verifiable, legally usable real-world building/facade and interior data for the JAMES BOND / Project Atlas game. This audit does not treat a visual reference, a map footprint or a procedural mesh as a surveyed asset.

## Executive finding

No reviewed source establishes a freely reusable, nationwide, photogrammetric facade dataset and a corresponding verified interior-floorplan dataset for all England and Scotland. The sources below are useful but materially narrower or differently licensed. Until reuse terms and geographic coverage are confirmed for each asset, the game must continue to label generated facades and interiors honestly as procedural.

## Sources reviewed

### 1. Ordnance Survey 3D Mesh (Beta)

- **What it contains:** A photorealistic 3D mesh of the landscape, including buildings and vegetation, generated from Ordnance Survey aerial imagery.
- **Availability:** OS describes the product as being in a trial stage. Sample data can be viewed/downloaded, and OS says it can fulfil only small orders at present.
- **Coverage:** The product is intended for areas of Great Britain, but the order page does not promise immediate full-country delivery.
- **Rights decision:** The reviewed order page carries OS copyright notice but does not set out a clear open-data licence permitting redistribution in a game. Do not bundle or transform it into the public game until written rights for game-engine use, derivative works and redistribution are confirmed.
- **Use status:** NOT INTEGRATED — LICENCE / DELIVERY SCOPE NOT VERIFIED.
- Official source: https://www.ordnancesurvey.co.uk/products/os-3d-mesh/order-data

### 2. Ordnance Survey Building Features

- **What it contains:** Nationwide building attributes such as footprint/shape, height, storeys, age, material, roof material/shape, use and access information. It is vector attribute data, not a photogrammetric texture mesh.
- **Availability:** A small sample is available; access to the complete product requires a Data Exploration Licence.
- **Use status:** NOT INTEGRATED — NOT PHOTOGRAMMETRY; FULL DATA RIGHTS NOT OBTAINED.
- Potential future role: improve building-specific procedural facade/roof generation if access and downstream game-use rights are obtained.
- Official source: https://www.ordnancesurvey.co.uk/products/os-building-features

### 3. Glasgow 3D city models derived from airborne LiDAR

- **What it contains:** A Glasgow City 3D model with terrain, tree-canopy and building products derived from high-density airborne LiDAR point clouds captured in 2020–2021.
- **Licence:** The Open Data Scotland listing identifies UK Open Government Licence v3.0 and CC-BY-SA 4.0.
- **Coverage and method:** Glasgow City only; it is LiDAR-derived, not photogrammetry. The existence of an open licence does not mean the dataset has already been converted into this game’s chunk schema.
- **Use status:** POTENTIAL CITY-SPECIFIC INPUT — FORMAT INGESTION AND ATTRIBUTION REVIEW REQUIRED.
- Official listing: https://opendata.scot/datasets/glasgow%2Bcity%2Bcouncil-glasgow%2B3d%2Bcity%2Bmodels%2Bderived%2Bfrom%2Bairborne%2Blidar%2Bpoint%2Bclouds%2Bopen%2Bdata/

### 4. Inner London Dwelling Dimensions Dataset (2017–2018)

- **What it describes:** Room dimensions and spatial attributes extracted from a sample of 2,007 inner-London dwelling floor plans; the study initially collected 5,278 plans and later excluded 1,840.
- **Access limitation:** UK Data Service explicitly states that the data collection consists only of metadata and documentation because the underlying data could not be archived due to legal, ethical or commercial constraints. The documentation is open access; the floor-plan data itself is not available as an open download.
- **Coverage:** A sample of inner London, not all London, England or Scotland; it is not a verified floor-plan database for the game’s specific OSM buildings.
- **Use status:** NOT AVAILABLE FOR GAME INGESTION.
- Source: https://reshare.ukdataservice.ac.uk/854993/

## Release rules for real-world assets

1. A model must have a stable source identifier, geographic footprint, capture date, coordinate reference system, stated method (photogrammetry/LiDAR/other), and explicit reuse licence.
2. A source image or 3D preview is not permission to extract, train on, modify or redistribute the underlying asset.
3. A building footprint, address, number of floors, or use classification does not establish a real interior plan.
4. Generated interiors must remain labelled procedural unless the exact building-specific plan source and reuse rights have been verified.
5. Unlicensed OS Mesh data, inaccessible floorplan records, and incomplete city-specific datasets must not be described as completed national photogrammetry or verified interior coverage.

## Remaining blockers

- Nationwide photogrammetric facade geometry and textures: no verified freely reusable source identified in this audit.
- Verified real-world interior floor plans for the bundled and on-demand OSM buildings: no sufficiently complete public dataset identified.
- Glasgow’s open LiDAR model may improve that city after data-format and attribution validation, but it cannot satisfy nationwide photogrammetry.
