"""
Direct ATS polling: Greenhouse, Lever, Ashby, Workday, SmartRecruiters.

Polls each company's public job-board API and normalizes results into the
same dict shape the Simplify feed uses, so job_bot.py can filter, dedupe,
and notify without knowing where a listing came from.

Slug = the company identifier in their careers URL:
  boards.greenhouse.io/<slug>   or  job-boards.greenhouse.io/<slug>
  jobs.lever.co/<slug>
  jobs.ashbyhq.com/<slug>
  workday: "<tenant>.<wdN>/<SiteName>" from <tenant>.<wdN>.myworkdayjobs.com/<SiteName>
  careers.smartrecruiters.com/<slug>

Workday boards are huge (thousands of postings), so we ask Workday to
search for WORKDAY_SEARCH server-side and cap pagination, then let
job_bot's INCLUDE/EXCLUDE filters do the real work.

To find a Workday slug you don't know: POST to
<tenant>.<wdN>.myworkdayjobs.com/wday/cxs/<tenant>/anything/jobs — 404 means
the tenant lives on that wdN, 422 means it doesn't — then read the real site
names out of https://<tenant>.<wdN>.myworkdayjobs.com/robots.txt.

Verify a list with:  python3 job_bot.py --check-ats

Boards found automatically from the links in the Simplify feed are kept in
boards/, one file per company, not here. See job_bot.py --suggest-boards.
"""

import concurrent.futures as cf
import json
import random
import re
import sys
import threading
import time
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path
from urllib.parse import parse_qs, urlparse

# ---------------------------------------------------------------------------
# YOUR TARGET COMPANIES  ("ats_kind", "slug")
# Tech starter list first, then as much of the Fortune 500 as these five ATS
# APIs expose. Every slug below was serving jobs when it was added. Replace
# freely with your own targets.
# ---------------------------------------------------------------------------
COMPANIES = [
    ("greenhouse", "spacex"),
    ("greenhouse", "doordashusa"),     # DoorDash
    ("greenhouse", "airbnb"),
    ("greenhouse", "lyft"),
    ("greenhouse", "pinterest"),
    ("greenhouse", "reddit"),
    ("greenhouse", "instacart"),
    ("greenhouse", "databricks"),
    ("greenhouse", "datadog"),
    ("greenhouse", "figma"),
    ("greenhouse", "stripe"),
    ("greenhouse", "coinbase"),
    # Fintech:
    ("greenhouse", "robinhood"),
    ("greenhouse", "affirm"),
    ("greenhouse", "sofi"),
    ("greenhouse", "betterment"),
    ("lever", "wealthfront"),
    # Consumer tech / SaaS:
    ("greenhouse", "cloudflare"),
    ("greenhouse", "twilio"),
    ("greenhouse", "asana"),
    ("greenhouse", "mongodb"),
    ("greenhouse", "samsara"),
    ("greenhouse", "squarespace"),
    ("greenhouse", "duolingo"),
    ("greenhouse", "discord"),
    ("greenhouse", "roblox"),
    ("greenhouse", "riotgames"),
    ("greenhouse", "heartflowinc"),    # Heartflow
    ("smartrecruiters", "westerndigital"),
    ("lever", "spotify"),
    ("lever", "tri"),                  # Toyota Research Institute
    ("ashby", "notion"),
    ("ashby", "rivianvw.tech"),        # Rivian & VW Group Technologies
    # Workday boards, verified Aug 2026:
    ("workday", "nvidia.wd5/NVIDIAExternalCareerSite"),
    ("workday", "target.wd5/targetcareers"),
    ("workday", "kla.wd1/Search"),                    # KLA
    ("workday", "kla.wd1/UR"),                        # KLA university site
    ("workday", "zoom.wd5/Zoom"),
    ("workday", "hp.wd5/ExternalCareerSite"),
    ("workday", "intel.wd1/External"),
    ("workday", "pfizer.wd1/PfizerCareers"),
    ("workday", "mastercard.wd1/CorporateCareers"),
    ("workday", "mastercard.wd1/Campus"),
    ("workday", "citi.wd5/2"),                        # Citi
    ("workday", "disney.wd5/disneycareer"),
    ("workday", "disney.wd5/disneycareerdc"),         # Disney campus site
    ("workday", "cvshealth.wd1/CVS_Health_Careers"),
    ("workday", "capitalone.wd12/Capital_One"),
    ("workday", "chewy.wd5/External"),
    ("workday", "nike.wd1/nke"),
    ("workday", "wf.wd1/WellsFargoJobs"),             # Wells Fargo
    ("workday", "sysco.wd5/syscocareers"),
    ("workday", "swa.wd1/external"),                  # Southwest Airlines
    ("workday", "tmobile.wd1/External"),              # T-Mobile
    ("workday", "etsy.wd5/Etsy_Careers"),
    ("workday", "usaa.wd1/USAAJOBSWD"),
    ("workday", "nationwide.wd1/Nationwide_Career"),
    ("workday", "genmills.wd1/GMI_External_Careers"),   # General Mills
    ("workday", "generalmotors.wd5/Careers_GM"),        # GM
    ("workday", "expedia.wd108/search"),
    ("workday", "priceline.wd1/BookingHoldings"),       # Booking Holdings
    ("workday", "hcmportal.wd5/Search"),                # UPS

    # -----------------------------------------------------------------------
    # Fortune 500, verified Sep 2026. Slugs were found by probing each
    # company's Workday tenant and reading the site names out of its
    # robots.txt, then confirming the board serves jobs. Companies whose
    # careers run on an ATS this module doesn't speak (Taleo, iCIMS,
    # SuccessFactors, Phenom, Eightfold, or a fully in-house site) can't be
    # polled directly and are covered only by the Simplify/Vansh/Jobright feeds —
    # that's most of the top ten, including Amazon, Apple, and UnitedHealth.
    # Walmart does have a Workday board; it was found later and is below.
    # Where a company posts internships on a separate campus site, that site
    # follows its main board.
    # -----------------------------------------------------------------------
    # Health care, pharma, and medical devices:
    ("workday", "mckesson.wd3/External_Careers"),
    ("workday", "cardinalhealth.wd1/EXT"),              # Cardinal Health
    ("workday", "cigna.wd5/cignacareers"),
    ("workday", "elevancehealth.wd1/ANT"),              # Elevance Health
    ("workday", "elevancehealth.wd1/ELV-ET"),           # early talent site
    ("workday", "centene.wd5/Centene_External"),
    ("workday", "humana.wd5/Humana_External_Career_Site"),
    ("workday", "hcahealthcare.wd3/hcacareers"),        # HCA Healthcare
    ("workday", "msd.wd5/SearchJobs"),                  # Merck
    ("workday", "bristolmyerssquibb.wd5/BMS"),
    ("workday", "abbott.wd5/abbottcareers"),
    ("workday", "thermofisher.wd5/ThermoFisherCareers"),
    ("workday", "danaher.wd1/DanaherJobs"),
    ("workday", "gilead.wd1/gileadcareers"),
    ("workday", "amgen.wd1/Careers"),
    ("workday", "regeneron.wd1/Careers"),
    ("workday", "modernatx.wd1/M_tx"),                  # Moderna
    ("workday", "viatris.wd5/External"),
    ("workday", "organon.wd5/SearchJobs"),
    ("workday", "zoetis.wd5/zoetis"),
    ("workday", "baxter.wd1/baxter"),
    ("workday", "medtronic.wd1/MedtronicCareers"),
    ("workday", "stryker.wd1/StrykerCareers"),
    ("workday", "edwards.wd5/EdwardsCareers"),          # Edwards Lifesciences
    ("workday", "labcorp.wd1/External"),
    ("workday", "iqvia.wd1/IQVIA"),
    ("workday", "davita.wd1/DKC_External"),             # DaVita
    ("workday", "henryschein.wd1/External_Careers"),
    ("workday", "owensminor.wd1/OMCareers"),            # Owens & Minor
    # Energy, utilities, and chemicals:
    ("workday", "chevron.wd5/jobs"),
    ("workday", "chevron.wd5/University"),
    ("workday", "mpc.wd1/MPCCareers"),                  # Marathon Petroleum
    ("workday", "conocophillips.wd1/External"),
    ("workday", "oxy.wd5/Corporate"),                   # Occidental Petroleum
    ("workday", "oxy.wd5/UniversityRelations"),
    ("workday", "devonenergy.wd5/Careers"),
    ("workday", "bakerhughes.wd5/BakerHughes"),
    ("workday", "williams.wd5/External"),               # The Williams Companies
    ("workday", "oneok.wd1/ONEOK"),
    ("workday", "dow.wd1/ExternalCareers"),
    ("workday", "dupont.wd5/Jobs"),
    ("workday", "ppg.wd5/PPG_CAREERS"),
    ("workday", "ecolab.wd1/Ecolab_External"),
    ("workday", "airproducts.wd5/AP0001"),              # Air Products
    ("workday", "corteva.wd5/Corteva"),
    ("workday", "mosaic.wd5/mosaic"),
    ("workday", "alcoa.wd5/Careers"),
    ("smartrecruiters", "Celanese"),
    ("workday", "dukeenergy.wd1/Search"),
    ("workday", "aep.wd1/AEPCareerSite"),               # American Electric Power
    ("workday", "xcelenergy.wd1/External"),
    ("workday", "eversource.wd1/ExternalSite"),
    ("workday", "ameren.wd1/External"),
    # Banks, insurers, and payments:
    ("workday", "usbank.wd1/US_Bank_Careers"),          # U.S. Bank
    ("workday", "pnc.wd5/External"),
    ("workday", "truist.wd1/Careers"),
    ("workday", "statestreet.wd1/Global"),              # State Street
    ("workday", "fifththird.wd5/53careers"),            # Fifth Third
    ("workday", "regions.wd5/Regions_Careers"),
    ("workday", "mtb.wd5/MTB"),                         # M&T Bank
    ("workday", "blackrock.wd1/BlackRock_Professional"),
    ("workday", "ally.wd1/Ally"),
    ("workday", "synchronyfinancial.wd5/careers"),      # Synchrony
    ("workday", "synchronyfinancial.wd5/University"),
    ("workday", "raymondjames.wd1/RaymondJamesCareers"),
    ("workday", "ameriprise.wd5/Ameriprise"),
    ("workday", "prudential.wd3/prudential"),
    ("workday", "massmutual.wd1/MMCareers"),            # MassMutual
    ("workday", "northwesternmutual.wd5/CORPORATE-CAREERS"),
    ("workday", "guardianlife.wd5/Guardian-Life-Careers"),
    ("workday", "pacificlife.wd1/PacificLifeCareers"),
    ("workday", "aig.wd1/aig"),                         # AIG
    ("workday", "aig.wd1/early_careers"),
    ("workday", "travelers.wd5/External"),
    ("workday", "thehartford.wd5/Careers_External"),    # The Hartford
    ("workday", "assurant.wd1/Assurant_Careers"),
    ("workday", "unum.wd1/External"),
    ("workday", "amfam.wd1/Careers"),                   # American Family
    ("workday", "amfam.wd1/AmFamGroupInternCareers"),
    ("workday", "allstate.wd5/allstate_careers"),
    ("workday", "tiaa.wd1/Search"),                     # TIAA
    ("workday", "fanniemae.wd1/FannieMaeCareers"),
    ("workday", "freddiemac.wd5/External"),
    ("workday", "visa.wd5/Visa"),
    ("workday", "fiserv.wd5/EXT"),
    ("workday", "fis.wd5/SearchJobs"),                  # FIS
    ("workday", "paypal.wd1/jobs"),
    ("workday", "spgi.wd5/SPGI_Careers"),               # S&P Global
    ("workday", "nasdaq.wd1/Global_External_Site"),
    ("greenhouse", "block"),
    # Technology and electronics:
    ("workday", "cisco.wd5/Cisco_Careers"),
    ("workday", "salesforce.wd12/External_Career_Site"),
    ("workday", "adobe.wd5/external_experienced"),
    ("workday", "broadcom.wd1/External_Career"),
    ("workday", "micron.wd1/External"),
    ("workday", "analogdevices.wd1/External"),          # Analog Devices
    ("workday", "amat.wd1/External"),                   # Applied Materials
    ("workday", "hpe.wd5/Jobsathpe"),                   # HPE
    ("workday", "kyndryl.wd5/KyndrylProfessionalCareers"),
    ("workday", "dxctechnology.wd1/DXCJobs"),           # DXC Technology
    ("workday", "jabil.wd5/Jabil_Careers"),
    ("workday", "flextronics.wd1/Careers"),             # Flex
    ("workday", "arrow.wd1/AC"),                        # Arrow Electronics
    ("workday", "avnet.wd1/External"),
    ("workday", "cdw.wd5/Careers"),                     # CDW
    ("workday", "motorolasolutions.wd5/Careers"),
    ("workday", "synnex.wd5/tdsynnexcareers"),          # TD SYNNEX
    ("workday", "netflix.wd108/Netflix"),
    ("workday", "paloaltonetworks.wd5/panwexternalcareers"),
    # Aerospace, defense, and industrials:
    ("workday", "boeing.wd1/EXTERNAL_CAREERS"),
    ("workday", "ngc.wd1/Northrop_Grumman_External_Site"),   # Northrop Grumman
    ("workday", "gdit.wd5/External_Career_Site"),       # General Dynamics IT
    ("workday", "gdit.wd5/gdit_earlytalent"),
    ("workday", "leidos.wd5/External"),
    ("workday", "caci.wd1/External"),                   # CACI
    ("workday", "bah.wd1/BAH_Jobs"),                    # Booz Allen Hamilton
    ("workday", "kbr.wd5/KBR_Careers"),                 # KBR
    ("workday", "geaerospace.wd5/GE_ExternalSite"),     # GE Aerospace
    ("workday", "gevernova.wd5/Vernova_ExternalSite"),  # GE Vernova
    ("workday", "cat.wd5/CaterpillarCareers"),          # Caterpillar
    ("workday", "cat.wd5/solarturbines"),               # Solar Turbines
    ("workday", "itw.wd5/External"),                    # Illinois Tool Works
    ("workday", "rockwellautomation.wd1/External_Rockwell_Automation"),
    ("workday", "3m.wd1/Search"),                       # 3M
    ("workday", "carrier.wd5/jobs"),
    ("workday", "tranetechnologies.wd12/Trane_Technologies_Careers"),
    ("workday", "jci.wd5/JCI"),                         # Johnson Controls
    ("workday", "dover.wd103/Dover"),
    ("workday", "xylem.wd5/xylem-careers"),
    ("workday", "sbdinc.wd1/Stanley_Black_Decker_Career_Site"),
    ("workday", "masco.wd1/Masco"),
    # Retail, food, and consumer:
    ("workday", "homedepot.wd5/CareerDepot"),           # Home Depot
    ("workday", "lowes.wd5/LWS_External_CS"),           # Lowe's
    ("workday", "tjx.wd1/TJX_EXTERNAL"),                # TJX
    ("workday", "dollartree.wd5/dollartreeus"),         # Dollar Tree
    ("workday", "gapinc.wd1/GAPINC"),                   # Gap
    ("workday", "carmax.wd1/External"),                 # CarMax
    ("workday", "autonation.wd5/Careers"),
    ("workday", "oreillyauto.wd1/oreilly"),             # O'Reilly Auto Parts
    ("workday", "dickssportinggoods.wd1/DSG"),          # Dick's Sporting Goods
    ("greenhouse", "carvana"),
    ("workday", "pg.wd5/1000"),                         # Procter & Gamble
    ("workday", "kimberlyclark.wd1/GLOBAL"),            # Kimberly-Clark
    ("workday", "coke.wd1/coca-cola-careers"),          # Coca-Cola
    ("workday", "tysonfoods.wd5/TSN"),                  # Tyson Foods
    ("workday", "smucker.wd5/US_External_Careers"),     # J.M. Smucker
    ("workday", "chipotle.wd5/ChipotleCareers"),
    ("workday", "mgmresorts.wd5/MGMCareers"),           # MGM Resorts
    ("workday", "usfoods.wd1/usfoodscareersExternal"),  # US Foods
    ("workday", "pfg.wd3/PFGCareers"),                  # Performance Food Group
    ("workday", "ferguson.wd1/Ferguson_Experienced"),
    # Telecom, media, transport, and services:
    ("workday", "verizon.wd12/verizon-careers"),
    ("workday", "att.wd1/ATTGeneral"),                  # AT&T
    ("workday", "warnerbros.wd5/global"),               # Warner Bros. Discovery
    ("workday", "interpublic.wd5/OMC"),                 # Omnicom
    ("workday", "chrobinson.wd5/CHRobinson"),           # C.H. Robinson
    ("workday", "ryder.wd5/RyderCareers"),
    ("workday", "jll.wd1/jllcareers"),                  # JLL

    # -----------------------------------------------------------------------
    # Added Oct 2026: companies that posted US analyst or data internships to
    # the Simplify feed between March and October without being polled here,
    # plus a few found by probing well-known boards directly. The slug is the
    # board each posting linked to, and each was checked for intern roles.
    # -----------------------------------------------------------------------
    # Finance and insurance:
    ("workday", "vanguard.wd5/vanguard_external"),
    ("workday", "fmr.wd1/targeted"),                    # Fidelity (campus roles)
    ("workday", "blackstone.wd1/Blackstone_Campus_Careers"),
    ("workday", "lplfinancial.wd1/university"),         # LPL Financial
    ("workday", "axos.wd5/Axos"),                       # Axos Bank
    ("workday", "fnbcorp.wd501/FNBCORP"),               # First National Bank
    ("greenhouse", "integrainterns"),                   # Integra FEC
    ("greenhouse", "perpay"),
    ("workday", "aoins.wd5/AutoOwners"),                # Auto-Owners Insurance
    ("workday", "gnw.wd1/GNW"),                         # Genworth
    ("workday", "sunlife.wd3/Campus"),                  # Sun Life
    ("workday", "emcins.wd5/EMC_Careers"),              # EMC Insurance
    ("workday", "alliedsolutions.wd501/Allied_External"),
    ("workday", "njm.wd1/njm"),                         # NJM Insurance
    # Health care:
    ("workday", "jj.wd5/JJ"),                           # Johnson & Johnson
    ("workday", "philips.wd3/jobs-and-careers"),
    ("greenhouse", "judihealth"),
    # Technology:
    ("workday", "copart.wd12/copart"),
    ("workday", "draftkings.wd1/Campus_Career_Portal"),
    ("greenhouse", "asteraearlycareer2027"),            # Astera Labs, 2027 board
    ("workday", "itron.wd5/Itron"),
    ("greenhouse", "testnisc"),                         # NISC
    ("workday", "qtsdatacenters.wd5/qts"),              # QTS
    ("workday", "risepoint.wd503/Risepoint"),
    ("greenhouse", "veeamsoftware"),                    # Veeam
    ("greenhouse", "flyzipline"),                       # Zipline
    ("ashby", "ibotta"),
    ("workday", "marvell.wd1/MarvellCareers2"),
    ("workday", "entegris.wd1/entegriscareers"),
    ("greenhouse", "andurilindustries"),                # Anduril
    ("workday", "bloomberg.wd1/Bloombergindustrygroup_External_Career_Site"),
    ("workday", "tel.wd3/tel-careers"),                 # Tokyo Electron
    ("workday", "nxp.wd3/careers"),                     # NXP Semiconductors
    ("workday", "tencent.wd1/Tencent_Careers"),
    ("ashby", "snowflake"),
    ("workday", "zebra.wd501/Zebra_careers"),           # Zebra Technologies
    ("greenhouse", "epicgames"),                        # Epic Games
    ("workday", "gartner.wd5/EXT"),
    ("greenhouse", "seatgeek"),
    # Consulting, media, and services:
    ("workday", "pwc.wd3/US_Entry_Level_Careers"),      # PwC
    ("workday", "rsm.wd1/RSMCareers"),                  # RSM
    ("workday", "crowe.wd12/external_careers"),
    ("workday", "icf.wd5/icfexternal_career_site"),     # ICF
    ("workday", "ankura.wd5/ankura"),
    ("workday", "cai.wd5/computer_aid"),                # CAI
    ("workday", "radiancetech.wd12/Radiance_External"), # Radiance Technologies
    ("smartrecruiters", "Resultant"),
    ("lever", "standtogether"),                         # Stand Together
    ("workday", "dowjones.wd1/Dow_Jones_Career"),       # Dow Jones
    ("workday", "livenation.wd503/LNExternalSite"),     # Live Nation
    ("greenhouse", "themjcos"),                         # The MJ Companies
    # Industrials, energy, and autos:
    ("workday", "globalhr.wd5/rec_rtx_ext_gateway"),    # RTX
    ("workday", "alliance.wd3/nissanjobs"),             # Nissan
    ("workday", "ttc.wd1/Toro_External_Careers"),       # Toro
    ("workday", "boseallaboutme.wd503/Bose_Careers"),   # Bose
    ("workday", "clarios.wd5/clarioscareers"),
    ("workday", "brunswick.wd1/search"),
    ("greenhouse", "thenuclearcompany"),                # The Nuclear Company
    ("workday", "dairynet.wd1/DPCcareers"),             # Dairyland Power
    # Retail, food, and consumer:
    ("workday", "walmart.wd504/WalmartExternal"),
    ("workday", "campbellsoup.wd5/externalcareers_globalsite"),  # Campbell's
    ("workday", "gfs.wd5/usjobs-gen-gfs"),              # Gordon Food Service
    ("workday", "hyvee.wd1/HyVeeCareers"),              # Hy-Vee
    ("workday", "ingredion.wd1/IngredionCareers"),
    ("workday", "uline.wd1/Uline_Careers"),
    ("greenhouse", "sharkninjaoperatingllc"),           # SharkNinja
    ("workday", "drivetime.wd1/DriveTime"),             # DriveTime
    ("workday", "standoutforgood.wd12/StandOutForGood"),  # Altar'd State
    ("workday", "wonder.wd1/WG"),
]

# Display names for the status message (slug -> friendly name).
_NAMES = {
    "spacex": "SpaceX", "doordashusa": "DoorDash", "nvidia": "NVIDIA",
    "kla": "KLA", "hp": "HP", "cvshealth": "CVS Health",
    "capitalone": "Capital One", "wf": "Wells Fargo",
    "swa": "Southwest Airlines", "citi": "Citi",
    "tmobile": "T-Mobile", "usaa": "USAA", "genmills": "General Mills",
    "generalmotors": "GM", "priceline": "Booking Holdings",
    "hcmportal": "UPS", "rivianvw": "Rivian & VW Tech",
    "sofi": "SoFi", "mongodb": "MongoDB", "riotgames": "Riot Games",
    "tri": "Toyota Research", "heartflowinc": "Heartflow",
    "westerndigital": "Western Digital",
    # Fortune 500 boards:
    "mckesson": "McKesson", "cardinalhealth": "Cardinal Health",
    "elevancehealth": "Elevance Health", "hcahealthcare": "HCA Healthcare",
    "msd": "Merck", "bristolmyerssquibb": "Bristol Myers Squibb",
    "thermofisher": "Thermo Fisher", "modernatx": "Moderna",
    "edwards": "Edwards Lifesciences", "iqvia": "IQVIA", "davita": "DaVita",
    "henryschein": "Henry Schein", "owensminor": "Owens & Minor",
    "mpc": "Marathon Petroleum", "conocophillips": "ConocoPhillips",
    "oxy": "Occidental Petroleum", "devonenergy": "Devon Energy",
    "bakerhughes": "Baker Hughes", "williams": "Williams", "oneok": "ONEOK",
    "dupont": "DuPont", "ppg": "PPG", "airproducts": "Air Products",
    "dukeenergy": "Duke Energy", "aep": "American Electric Power",
    "xcelenergy": "Xcel Energy",
    "usbank": "U.S. Bank", "pnc": "PNC", "statestreet": "State Street",
    "fifththird": "Fifth Third", "regions": "Regions Bank", "mtb": "M&T Bank",
    "blackrock": "BlackRock", "synchronyfinancial": "Synchrony",
    "raymondjames": "Raymond James", "massmutual": "MassMutual",
    "northwesternmutual": "Northwestern Mutual",
    "guardianlife": "Guardian Life", "pacificlife": "Pacific Life",
    "aig": "AIG", "thehartford": "The Hartford", "amfam": "American Family",
    "tiaa": "TIAA", "fanniemae": "Fannie Mae", "freddiemac": "Freddie Mac",
    "fis": "FIS", "paypal": "PayPal", "spgi": "S&P Global",
    "nasdaq": "Nasdaq",
    "analogdevices": "Analog Devices", "amat": "Applied Materials",
    "hpe": "HPE", "dxctechnology": "DXC Technology", "flextronics": "Flex",
    "arrow": "Arrow Electronics", "cdw": "CDW",
    "motorolasolutions": "Motorola Solutions", "synnex": "TD SYNNEX",
    "paloaltonetworks": "Palo Alto Networks",
    "ngc": "Northrop Grumman", "gdit": "General Dynamics IT", "caci": "CACI",
    "bah": "Booz Allen Hamilton", "kbr": "KBR", "geaerospace": "GE Aerospace",
    "gevernova": "GE Vernova", "cat": "Caterpillar",
    "itw": "Illinois Tool Works",
    "rockwellautomation": "Rockwell Automation",
    "tranetechnologies": "Trane Technologies", "jci": "Johnson Controls",
    "sbdinc": "Stanley Black & Decker",
    "homedepot": "Home Depot", "lowes": "Lowe's", "tjx": "TJX",
    "dollartree": "Dollar Tree", "gapinc": "Gap", "carmax": "CarMax",
    "autonation": "AutoNation", "oreillyauto": "O'Reilly Auto Parts",
    "dickssportinggoods": "Dick's Sporting Goods",
    "pg": "Procter & Gamble", "kimberlyclark": "Kimberly-Clark",
    "coke": "Coca-Cola", "tysonfoods": "Tyson Foods",
    "smucker": "J.M. Smucker", "mgmresorts": "MGM Resorts",
    "usfoods": "US Foods", "pfg": "Performance Food Group",
    "att": "AT&T", "warnerbros": "Warner Bros. Discovery",
    "interpublic": "Omnicom", "chrobinson": "C.H. Robinson", "jll": "JLL",
    # Added Oct 2026:
    "fmr": "Fidelity Investments", "lplfinancial": "LPL Financial",
    "axos": "Axos Bank", "fnbcorp": "First National Bank",
    "integrainterns": "Integra FEC", "aoins": "Auto-Owners Insurance",
    "gnw": "Genworth Financial", "sunlife": "Sun Life",
    "emcins": "EMC Insurance", "alliedsolutions": "Allied Solutions",
    "njm": "NJM Insurance", "jj": "Johnson & Johnson",
    "judihealth": "Judi Health", "draftkings": "DraftKings",
    "asteraearlycareer2027": "Astera Labs", "testnisc": "NISC",
    "qtsdatacenters": "QTS", "veeamsoftware": "Veeam", "flyzipline": "Zipline",
    "andurilindustries": "Anduril", "bloomberg": "Bloomberg Industry Group",
    "tel": "Tokyo Electron", "nxp": "NXP Semiconductors",
    "zebra": "Zebra Technologies", "epicgames": "Epic Games",
    "seatgeek": "SeatGeek", "pwc": "PwC", "rsm": "RSM", "icf": "ICF",
    "cai": "CAI", "radiancetech": "Radiance Technologies",
    "standtogether": "Stand Together", "dowjones": "Dow Jones",
    "livenation": "Live Nation", "themjcos": "The MJ Companies",
    "globalhr": "RTX", "alliance": "Nissan", "ttc": "Toro",
    "boseallaboutme": "Bose", "thenuclearcompany": "The Nuclear Company",
    "dairynet": "Dairyland Power", "campbellsoup": "Campbell's",
    "gfs": "Gordon Food Service", "hyvee": "Hy-Vee",
    "sharkninjaoperatingllc": "SharkNinja", "drivetime": "DriveTime",
    "standoutforgood": "Altar'd State",
}


def _name_key(slug):
    """'hcmportal.wd5/Search' -> 'hcmportal', the key into _NAMES."""
    return slug.split("/", 1)[0].split(".")[0].lower()


def display_name(slug):
    """'hcmportal.wd5/Search' -> 'UPS'. Used for embeds and cross-source dedupe."""
    key = _name_key(slug)
    return _NAMES.get(key) or _BOARD_NAMES.get(slug.lower()) or key.title()


def company_names(companies=None):
    """Human-readable names for every configured board, alphabetical."""
    names = {display_name(slug) for _kind, slug in (companies or COMPANIES)}
    return sorted(names, key=lambda n: n.lower())


# ---------------------------------------------------------------------------
# FOUND BOARDS
# Boards read off the feed's links by `job_bot.py --suggest-boards`, one file
# per company in boards/, so a pull request adding one company never
# conflicts with another. Each file carries the company name the feed uses,
# so its listings dedupe against the feed's copies. A board that's also in
# COMPANIES above is skipped. Deleting a file stops polling that company.
#
# board_notes.json holds what isn't polled: boards proposed in a pull request
# ("proposed", kept after merging or closing so a declined board isn't
# offered again), boards that didn't respond ("failed"), and companies whose
# links point somewhere this module can't poll ("unsupported").
#
# board_queue.json holds boards picked by hand, or by an assistant, for review:
# --suggest-boards treats each like a board a feed linked to, so with
# --open-prs every queued company gets its own pull request.
# ---------------------------------------------------------------------------
FOUND_DIR = Path(__file__).parent / "boards"
NOTES_FILE = Path(__file__).parent / "board_notes.json"
QUEUE_FILE = Path(__file__).parent / "board_queue.json"

# Found boards' names, by whole slug rather than _NAMES's tenant: one Workday
# tenant can host several companies' sites (relx is Elsevier and LexisNexis).
_BOARD_NAMES = {}


def _read_json(path):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return None


def load_found():
    """{file stem: {"company": ..., "boards": [{"kind", "slug", "added"}]}}."""
    found = {}
    for path in sorted(FOUND_DIR.glob("*.json")):
        data = _read_json(path)
        if isinstance(data, dict) and isinstance(data.get("boards"), list):
            found[path.stem] = data
    return found


def save_found(stem, data):
    FOUND_DIR.mkdir(exist_ok=True)
    path = FOUND_DIR / f"{stem}.json"
    path.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")
    return path


def load_notes():
    """board_notes.json, with empty sections if it's missing or unreadable."""
    data = _read_json(NOTES_FILE)
    data = data if isinstance(data, dict) else {}
    for section in ("proposed", "failed", "unsupported"):
        if not isinstance(data.get(section), dict):
            data[section] = {}
    return data


def save_notes(data):
    NOTES_FILE.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")


def load_queue():
    """board_queue.json: {"kind/slug": {"company", "why", "queued"}}, or {}."""
    data = _read_json(QUEUE_FILE)
    return {tag: v for tag, v in data.items() if isinstance(v, dict)} \
        if isinstance(data, dict) else {}


def save_queue(data):
    QUEUE_FILE.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")


def board_url(kind, slug):
    """Where a person would open the board."""
    if kind == "workday":
        host, site = slug.split("/", 1)
        return f"https://{host}.myworkdayjobs.com/{site}"
    return {"greenhouse": "https://job-boards.greenhouse.io/{}",
            "lever": "https://jobs.lever.co/{}",
            "ashby": "https://jobs.ashbyhq.com/{}",
            "smartrecruiters": "https://jobs.smartrecruiters.com/{}"}[kind].format(slug)


def _add_found(found):
    have = {(kind, slug.lower()) for kind, slug in COMPANIES}
    for data in found.values():
        for b in data["boards"]:
            if not isinstance(b, dict) or b.get("kind") not in _FETCHERS \
                    or not b.get("slug"):
                continue
            if (b["kind"], b["slug"].lower()) in have:
                continue
            have.add((b["kind"], b["slug"].lower()))
            COMPANIES.append((b["kind"], b["slug"]))
            if data.get("company"):
                _BOARD_NAMES[b["slug"].lower()] = data["company"]


# Hosts a feed link can point at that this module can't poll, with the name
# board_notes.json gives them. EU Greenhouse and Lever boards answer on separate
# APIs, so they're listed before the plain hosts below would match them.
_OTHER_BOARDS = [
    ("eu.greenhouse.io", "Greenhouse EU"), ("eu.lever.co", "Lever EU"),
    ("icims.com", "iCIMS"), ("taleo.net", "Taleo"),
    ("oraclecloud.com", "Oracle Cloud"), ("successfactors.com", "SuccessFactors"),
    ("successfactors.eu", "SuccessFactors"), ("jobs.sap.com", "SuccessFactors"),
    ("eightfold.ai", "Eightfold"), ("jobvite.com", "Jobvite"),
    ("workable.com", "Workable"), ("rippling.com", "Rippling"),
    ("paylocity.com", "Paylocity"), ("avature.net", "Avature"),
    ("bamboohr.com", "BambooHR"), ("ultipro.com", "UKG"), ("ukg.net", "UKG"),
    ("adp.com", "ADP"), ("dayforcehcm.com", "Dayforce"), ("breezy.hr", "Breezy"),
    ("applytojob.com", "JazzHR"), ("recruitee.com", "Recruitee"),
    ("teamtailor.com", "Teamtailor"), ("pinpointhq.com", "Pinpoint"),
    ("phenompeople.com", "Phenom"), ("brassring.com", "BrassRing"),
    ("csod.com", "Cornerstone"), ("linkedin.com", "LinkedIn"),
    ("simplify.jobs", "Simplify"), ("jobright.ai", "Jobright"),
    ("go.vansh.nyc", "Vansh"),
]

# {tenant}.wdN.myworkdayjobs.com/[locale/]{site}/... or
# wdN.myworkdaysite.com/[locale/]recruiting/{tenant}/{site}/...
_WORKDAY_LINK = re.compile(
    r"//(?:([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com|(wd\d+)\.myworkdaysite\.com)"
    r"/(?:[a-z]{2}-[a-z]{2}/)?(?:recruiting/([^/?#]+)/)?([^/?#]+)", re.I)


def board_for_link(url):
    """Which board a posting link comes from. ('workday', 'hyvee.wd1/HyVeeCareers')
    for one fetch_ats can poll; (None, 'iCIMS') or (None, 'amazon.jobs') for
    one it can't."""
    p = urlparse(url or "")
    host = p.netloc.lower().removeprefix("www.")
    if not host:
        return None, "no link"
    for domain, label in _OTHER_BOARDS:
        if host == domain or host.endswith("." + domain):
            return None, label
    parts = [x for x in p.path.split("/") if x]
    if m := _WORKDAY_LINK.search(url):
        tenant, site = (m[1] or m[4] or "").lower(), m[5]
        if tenant and site.lower() not in ("job", "details", "apply", "login"):
            return "workday", f"{tenant}.{(m[2] or m[3]).lower()}/{site}"
        return None, "Workday"
    if host.endswith("greenhouse.io"):
        if token := parse_qs(p.query).get("for"):
            return "greenhouse", token[0].lower()
        if parts and parts[0] != "embed":
            return "greenhouse", parts[0].lower()
        return None, "Greenhouse"
    if host == "jobs.lever.co" and parts:
        return "lever", parts[0].lower()
    if host == "jobs.ashbyhq.com" and parts:
        return "ashby", parts[0]
    if host.endswith("smartrecruiters.com") and parts:
        return "smartrecruiters", parts[0]
    if "gh_jid=" in p.query:
        return None, "Greenhouse on its own site"
    return None, host


# Server-side search terms for Workday boards (they're too big to pull whole).
# Each term is a separate query; results are deduped by id.
WORKDAY_SEARCHES = ["intern", "co-op"]
_COOP_RE = re.compile(r"\bco-?ops?\b", re.I)
_WD_PAGE = 20      # Workday's max page size
_WD_CAP = 200      # max results per board per run

_TIMEOUT = 25

# Every company on a Workday server (wd1, wd5, ...) shares that server's rate
# limit, and wd1 and wd5 hold most of the boards. So each server gets its own
# workers and its own pace, and a slow one doesn't hold up the others.
_WORKERS = 8                             # each of the other job-board services
_WD_WORKERS = 4                          # each Workday server
_WD_GAP = 0.25                           # seconds between requests to one server
_WD_PAUSES = (15, 30, 60)                # quiet time after a refusal, in seconds
_WD_RECOVER = 50                         # answers in a row before full pace again
_WD_MAX_PAUSED = 120                     # most seconds a server is paused per run


class Refused(Exception):
    """A Workday server kept answering 429, so it's left alone for this run."""


class _Pace:
    """Spaces out requests to one Workday server. A 429 stops all requests to
    it for a while, then they resume more slowly, and return to full pace after
    _WD_RECOVER answers in a row. One that's refused again after the last pause,
    or has been paused for _WD_MAX_PAUSED in all, isn't asked anything more this
    run: a 429 there is a Cloudflare check, and pushing on only keeps it up."""

    def __init__(self):
        self.lock = threading.Lock()
        self.gap = _WD_GAP
        self.next = self.resume = 0.0
        self.refusals = self.requests = self.refused = 0
        self.answers = self.paused = 0
        self.closed = False

    def wait(self):
        """Block until this server may be asked again; returns the send time."""
        while True:
            with self.lock:
                if self.closed:
                    raise Refused("HTTP 429, not asked again this run")
                now = time.monotonic()
                at = max(self.next, self.resume)
                if at <= now:
                    self.next = now + self.gap
                    self.requests += 1
                    return now
            time.sleep(at - now)

    def refuse(self, sent):
        with self.lock:
            self.refused += 1
            # Requests already out when the pause began are the same refusal.
            if self.closed or sent < self.resume:
                return
            self.answers = 0
            pause = (*_WD_PAUSES, float("inf"))[self.refusals]
            if self.paused + pause > _WD_MAX_PAUSED:
                self.closed = True
                return
            self.paused += pause
            self.resume = time.monotonic() + pause
            self.refusals += 1
            self.gap *= 1.5

    def answered(self, sent):
        with self.lock:
            if not self.refusals or sent < self.resume:
                return
            self.answers += 1
            if self.answers >= _WD_RECOVER:
                self.gap, self.refusals, self.answers = _WD_GAP, 0, 0


_paces = defaultdict(_Pace)              # Workday server -> its _Pace
_paces_lock = threading.Lock()


def _server(kind, slug):
    """What a board shares its rate limit with: 'wd1', or 'greenhouse'."""
    return slug.split("/", 1)[0].rpartition(".")[2] if kind == "workday" else kind


def _wd_get(server, req, ctx):
    with _paces_lock:
        pace = _paces[server]
    while True:
        sent = pace.wait()
        try:
            with urllib.request.urlopen(req, timeout=_TIMEOUT, context=ctx) as r:
                body = r.read()
            pace.answered(sent)
            return json.loads(body.decode())
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            e.close()
            pace.refuse(sent)


def _get(url, ssl_ctx):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=_TIMEOUT, context=ssl_ctx) as r:
        return json.loads(r.read().decode())


def _iso_to_epoch(s):
    if not s:
        return 0
    try:
        from datetime import datetime
        return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp())
    except (ValueError, TypeError):
        return 0


# --- per-ATS fetchers: each returns a list of normalized job dicts ----------

def _greenhouse(slug, ctx):
    d = _get(f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs", ctx)
    out = []
    for j in d.get("jobs", []):
        out.append({
            "id": f"gh-{slug}-{j['id']}",
            "company_name": display_name(slug),
            "title": j.get("title", ""),
            "locations": [j.get("location", {}).get("name", "")],
            "url": j.get("absolute_url", ""),
            "date_posted": _iso_to_epoch(j.get("first_published")
                                         or j.get("updated_at")),
            "terms": [],           # ATS boards don't tag seasons
            "active": True,
            "is_visible": True,
            "source": f"ats:{slug}",
        })
    return out


def _lever(slug, ctx):
    d = _get(f"https://api.lever.co/v0/postings/{slug}?mode=json", ctx)
    out = []
    for j in d if isinstance(d, list) else []:
        loc = (j.get("categories") or {}).get("location", "")
        out.append({
            "id": f"lv-{slug}-{j.get('id')}",
            "company_name": display_name(slug),
            "title": j.get("text", ""),
            "locations": [loc],
            "url": j.get("hostedUrl", ""),
            "date_posted": int((j.get("createdAt") or 0) / 1000),  # ms epoch
            "terms": [],
            "active": True,
            "is_visible": True,
            "source": f"ats:{slug}",
        })
    return out


def _ashby(slug, ctx):
    d = _get(f"https://api.ashbyhq.com/posting-api/job-board/{slug}", ctx)
    out = []
    for j in d.get("jobs", []):
        if not j.get("isListed", True):
            continue
        out.append({
            "id": f"as-{slug}-{j.get('id')}",
            "company_name": display_name(slug),
            "title": j.get("title", ""),
            "locations": [j.get("location", "")],
            "url": j.get("jobUrl") or j.get("applyUrl", ""),
            "date_posted": _iso_to_epoch(j.get("publishedAt")),
            "terms": [],
            "active": True,
            "is_visible": True,
            "source": f"ats:{slug}",
        })
    return out


# SmartRecruiters gives country as an ISO-2 code. Map the common ones to real
# names so job_bot's US filter can read them — an unmapped foreign location
# just looks unknown, which that filter already rejects. Never emit a bare
# 2-letter code: "ca"/"in"/"de" would collide with US state abbreviations.
_ISO2 = {
    "us": "United States", "ca": "Canada", "mx": "Mexico", "br": "Brazil",
    "ar": "Argentina", "cl": "Chile", "co": "Colombia", "cr": "Costa Rica",
    "gb": "United Kingdom", "uk": "United Kingdom", "ie": "Ireland",
    "fr": "France", "de": "Germany", "es": "Spain", "pt": "Portugal",
    "it": "Italy", "nl": "Netherlands", "be": "Belgium", "ch": "Switzerland",
    "at": "Austria", "se": "Sweden", "no": "Norway", "dk": "Denmark",
    "fi": "Finland", "pl": "Poland", "ro": "Romania", "tr": "Turkey",
    "il": "Israel", "ae": "UAE", "sa": "Saudi Arabia", "za": "South Africa",
    "eg": "Egypt", "ng": "Nigeria", "ke": "Kenya", "in": "India",
    "cn": "China", "hk": "Hong Kong", "tw": "Taiwan", "jp": "Japan",
    "kr": "Korea", "sg": "Singapore", "my": "Malaysia", "th": "Thailand",
    "vn": "Vietnam", "ph": "Philippines", "id": "Indonesia",
    "au": "Australia", "nz": "New Zealand",
}

_SR_PAGE = 100     # SmartRecruiters' max page size
_SR_CAP = 600      # max postings per board per run


def _smartrecruiters(slug, ctx):
    out, offset, total = [], 0, _SR_CAP
    ident = slug
    while offset < min(total, _SR_CAP):
        d = _get("https://api.smartrecruiters.com/v1/companies/"
                 f"{slug}/postings?limit={_SR_PAGE}&offset={offset}", ctx)
        total = d.get("totalFound", 0)
        posts = d.get("content") or []
        if not posts:
            break
        for j in posts:
            loc = j.get("location") or {}
            ident = (j.get("company") or {}).get("identifier") or ident
            parts = [loc.get("city"), loc.get("region"),
                     _ISO2.get((loc.get("country") or "").lower())]
            where = ", ".join(p for p in parts if p)
            if loc.get("remote") and "remote" not in where.lower():
                where = f"Remote — {where}" if where else "Remote"
            out.append({
                "id": f"sr-{slug}-{j.get('id')}",
                "company_name": display_name(slug),
                "title": j.get("name", "").strip(),
                "locations": [where],
                "url": f"https://jobs.smartrecruiters.com/{ident}/{j.get('id')}",
                "date_posted": _iso_to_epoch(j.get("releasedDate")),
                "terms": [],
                "active": True,
                "is_visible": True,
                "source": f"ats:{slug}",
            })
        offset += _SR_PAGE
    return out


def _wd_posted_to_epoch(s):
    """'Posted Today' / 'Posted Yesterday' / 'Posted 7 Days Ago' -> epoch."""
    s = (s or "").lower()
    now = int(time.time())
    if "today" in s:
        return now
    if "yesterday" in s:
        return now - 86400
    for tok in s.replace("+", "").split():
        if tok.isdigit():
            return now - int(tok) * 86400
    return 0


def _workday(slug, ctx):
    host, site = slug.split("/", 1)          # "nvidia.wd5", "NVIDIAExternalCareerSite"
    tenant = host.split(".")[0]
    base = f"https://{host}.myworkdayjobs.com"
    api = f"{base}/wday/cxs/{tenant}/{site}/jobs"
    seen_ids, out = set(), []
    for term in WORKDAY_SEARCHES:
        offset, total = 0, _WD_CAP
        while offset < min(total, _WD_CAP):
            body = json.dumps({"appliedFacets": {}, "limit": _WD_PAGE,
                               "offset": offset, "searchText": term}).encode()
            req = urllib.request.Request(api, data=body, headers={
                "User-Agent": "Mozilla/5.0",
                "Content-Type": "application/json",
                "Accept": "application/json",
            })
            d = _wd_get(_server("workday", slug), req, ctx)
            total = d.get("total", 0)
            posts = d.get("jobPostings", [])
            if not posts:
                break
            # The intern search already finds nearly everything, so the co-op
            # one goes on only while its pages still have co-op titles.
            if term == "co-op" and not any(_COOP_RE.search(j.get("title") or "")
                                           for j in posts):
                total = 0
            for j in posts:
                path = j.get("externalPath", "")
                bullets = j.get("bulletFields") or []
                req_id = bullets[0] if bullets else path
                jid = f"wd-{tenant}-{req_id}"
                if jid in seen_ids:
                    continue
                seen_ids.add(jid)
                out.append({
                    "id": jid,
                    "company_name": display_name(slug),
                    "title": j.get("title", ""),
                    "locations": [j.get("locationsText", "")],
                    "url": f"{base}/en-US/{site}{path}",
                    "date_posted": _wd_posted_to_epoch(j.get("postedOn")),
                    "terms": [],
                    "active": True,
                    "is_visible": True,
                    "source": f"ats:{tenant}",
                })
            offset += _WD_PAGE
    return out


_FETCHERS = {"greenhouse": _greenhouse, "lever": _lever, "ashby": _ashby,
             "workday": _workday, "smartrecruiters": _smartrecruiters}

_add_found(load_found())


# --- public API -------------------------------------------------------------

def fetch_ats(ssl_ctx, companies=None, failed=None):
    """Fetch all configured boards in parallel. Failures are logged, not fatal.
    Listings carry their board as source_key, and the boards that didn't load
    are added to `failed`: their jobs are missing, not closed."""
    companies = companies or COMPANIES
    jobs, failures = [], []
    _paces.clear()

    def one(item):
        kind, slug = item
        try:
            return _FETCHERS[kind](slug, ssl_ctx), None
        except Exception as e:
            return [], (kind, slug, f"{type(e).__name__}: {e}")
        finally:
            finished[_server(kind, slug)] = time.monotonic()

    servers = defaultdict(list)
    for item in companies:
        servers[_server(*item)].append(item)
    start, finished, pools, results = time.monotonic(), {}, [], {}
    try:
        for server, items in servers.items():
            size = _WD_WORKERS if items[0][0] == "workday" else _WORKERS
            pools.append(ex := cf.ThreadPoolExecutor(min(size, len(items))))
            # In a new order each run, so when a server cuts a run short it
            # isn't always the same companies that miss out.
            for item in random.sample(items, len(items)):
                results[item] = ex.submit(one, item)
        for kind, slug in companies:
            result, err = results[(kind, slug)].result()
            jobs.extend({**j, "source_key": f"{kind}/{slug}"} for j in result)
            if err:
                if failed is not None:
                    failed.add(f"{kind}/{slug}")
                failures.append(err)
    finally:
        for ex in pools:
            ex.shutdown(cancel_futures=True)

    for kind, slug, msg in failures:
        print(f"  WARN ats {kind}/{slug}: {msg}", file=sys.stderr)
    print(f"  fetched {len(jobs):,} from {len(companies)} ATS boards"
          f" ({len(failures)} failed)")
    lost = defaultdict(int)
    for kind, slug, _ in failures:
        lost[_server(kind, slug)] += 1
    for server in sorted(servers, key=finished.get, reverse=True):
        line = (f"    {server:<16}{finished[server] - start:>5.0f}s"
                f"  {len(servers[server])} boards, {lost[server]} failed")
        if pace := _paces.get(server):
            line += f"; {pace.requests} requests, {pace.refused} refused"
        print(line)
    return jobs


def probe_boards(ssl_ctx, boards):
    """[(kind, slug)] -> [(listings, None) or (None, error)], in order, for
    deciding whether a board is worth adding."""
    _paces.clear()

    def one(item):
        kind, slug = item
        try:
            return _FETCHERS[kind](slug, ssl_ctx), None
        except Exception as e:
            return None, f"{type(e).__name__}: {e}"

    with cf.ThreadPoolExecutor(min(8, max(1, len(boards)))) as ex:
        return list(ex.map(one, boards))


def check_ats(ssl_ctx, companies=None):
    """Verify every configured slug responds. For --check-ats."""
    companies = companies or COMPANIES
    ok = True
    for kind, slug in companies:
        try:
            n = len(_FETCHERS[kind](slug, ssl_ctx))
            print(f"    OK  {kind:<10} {slug:<28} {n} open roles")
        except Exception as e:
            ok = False
            print(f"  FAIL  {kind:<10} {slug:<28} {type(e).__name__}: {e}")
    return ok
