"""The owner-confirmed correction must survive map, search and detail exports."""
import gzip,json,re,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
ALIAS='e2c8b475-fc14-4667-aef1-5ec74fc757b5'
CANON='68a24075-2bca-48fe-875f-55048e9c2e85'
def load(path):return json.loads((ROOT/path).read_text('utf8'))
class MercersLocationTest(unittest.TestCase):
 def test_corrected_dataset_keeps_both_stable_ids(self):
  text=(ROOT/'datasets/dive-sites.js').read_text('utf8')
  rows=json.JSONDecoder().raw_decode(text.split('window.DIVE_SITES_DATA=',1)[1])[0]
  by={r[12]:r for r in rows}
  for sid in (ALIAS,CANON):
   self.assertEqual(by[sid][1:3],[51.25119,-0.13631])
   self.assertEqual(by[sid][9:11],['United Kingdom','Surrey'])
 def test_uuid_details_share_reviewed_identity_and_original_hero(self):
  # Build UUID views from tracked sources; ignored local export snapshots are
  # deliberately absent from a clean checkout and cannot be a test dependency.
  from tools import generate_seo_pages as seo
  rows=seo.load_rows();metadata=seo.record_policy.normalize_records(rows,seo.load_summaries())
  photos=seo.load_photos()
  views=[]
  for row in rows:
   sid=row[12]
   if sid not in (ALIAS,CANON):continue
   views.append({**metadata[sid],'site_id':sid,'name':row[0],'lat':row[1],'lon':row[2],
                 'country':row[9],'region':row[10],'photo':photos[sid],
                 'sources':seo.record_policy.public_source_links(metadata[sid])})
  seo.record_policy.canonicalize_views(views)
  by_id={value['site_id']:value for value in views}
  for sid in (ALIAS,CANON):
   value=by_id[sid]
   self.assertEqual(value['canonical_id'],CANON)
   self.assertEqual(set(value['identity_members']),{ALIAS,CANON})
   self.assertEqual(value['country'],'United Kingdom')
   self.assertEqual(value['region'],'Surrey')
   self.assertIn('469277cc5a14ad550f0ab99c63169a16226054f66f32e7f79d8d206e8b25e5e5',value['photo']['src'])
   self.assertTrue(any('padi.com/dive-site/united-kingdom/mercers-lake-redhill/' in str(s) for s in value['sources']))
 def test_both_static_routes_keep_the_same_reviewed_lake_photo(self):
  for slug in ('mercers-lake','mercers-lake-redhill'):
   text=(ROOT/f'dive-sites/{slug}/index.html').read_text('utf8')
   self.assertIn('data-canonical-id="'+CANON+'"',text)
   self.assertIn('469277cc5a14ad550f0ab99c63169a16226054f66f32e7f79d8d206e8b25e5e5',text)
   self.assertNotIn('47.372920',text)
   self.assertIn('Surrey',text)
 def test_confirmed_review_retains_source_evidence(self):
  decision=next(r for r in load('tools/dive_site_record_reviews.json')['identities'] if r.get('canonical_id')==CANON)
  self.assertEqual(decision['status'],'confirmed')
  self.assertEqual(set(decision['site_ids']),{ALIAS,CANON})
  self.assertTrue(any('oysterdiving.com' in u for u in decision['evidence']))
 def test_search_and_area_membership_use_surrey(self):
  search=json.loads(gzip.decompress((ROOT/'datasets/dive-site-search-locations.json.gz').read_bytes()))['bySiteId'][ALIAS]
  self.assertEqual(search['stateProvince'],['Surrey'])
  self.assertEqual(search['_provenance']['adminCountry'],'United Kingdom')
  index=load('regions/area-index.json')
  row=next(i for i,r in enumerate(index['sites']) if r['site_id']==ALIAS)
  memberships=[r for r in index['areas'] if row in r['site_indices']]
  self.assertTrue(any(r['label']=='Surrey' for r in memberships))
  self.assertFalse(any(r['label'] in ('Switzerland','Zürich') for r in memberships))
 def test_recommendation_cache_uses_matching_lake_credit(self):
  page=(ROOT/'dive-sites/mercers-lake/index.html').read_text('utf8')
  filename=re.search(r'recommendation-candidates-[a-f0-9]+\.json',page).group()
  values=load('dive-sites/'+filename)
  for sid in (ALIAS,CANON):
   row=next(r for r in values if r['site_id']==sid)
   self.assertEqual(row['region'],'Surrey')
   self.assertEqual(row['lat'],51.25119)
   self.assertIn('469277cc5a14ad550f0ab99c63169a16226054f66f32e7f79d8d206e8b25e5e5',row['photo'])
   self.assertEqual(row['photo_credit'],'Peter Trimming · CC BY-SA 2.0 · Wikimedia Commons')
