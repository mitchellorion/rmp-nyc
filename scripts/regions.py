# New York State's ten economic development regions, by county. NYC keeps its five boroughs.
REGIONS = {
    "Long Island": ["Nassau", "Suffolk"],
    "Hudson Valley": ["Dutchess", "Orange", "Putnam", "Rockland", "Sullivan", "Ulster", "Westchester"],
    "Capital Region": ["Albany", "Columbia", "Greene", "Rensselaer", "Saratoga", "Schenectady", "Warren", "Washington"],
    "Mohawk Valley": ["Fulton", "Herkimer", "Montgomery", "Oneida", "Otsego", "Schoharie"],
    "North Country": ["Clinton", "Essex", "Franklin", "Hamilton", "Jefferson", "Lewis", "Saint Lawrence"],
    "Central NY": ["Cayuga", "Cortland", "Madison", "Onondaga", "Oswego"],
    "Southern Tier": ["Broome", "Chemung", "Chenango", "Delaware", "Schuyler", "Steuben", "Tioga", "Tompkins"],
    "Finger Lakes": ["Genesee", "Livingston", "Monroe", "Ontario", "Orleans", "Seneca", "Wayne", "Wyoming", "Yates"],
    "Western NY": ["Allegany", "Cattaraugus", "Chautauqua", "Erie", "Niagara"],
}
NYC_COUNTIES = {"New York": "Manhattan", "Kings": "Brooklyn", "Queens": "Queens", "Bronx": "Bronx", "Richmond": "Staten Island"}
REGION_OF = {c: r for r, cs in REGIONS.items() for c in cs}
