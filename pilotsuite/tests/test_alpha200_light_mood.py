"""Synthetic native light capability and weather projection. No real service."""
import unittest
from datetime import datetime,timezone
from tests import test_alpha149_events as events
import ha_user_data as ha

K=dict(supported_color_modes=['color_temp'],min_color_temp_kelvin=3000,max_color_temp_kelvin=5000,color_mode='color_temp',color_temp_kelvin=3300,brightness=100)
R=dict(supported_color_modes=['rgbw'],color_mode='rgbw',rgbw_color=[1,2,3,4],brightness=100)

class LightMood(unittest.TestCase):
    def setUp(self):
        c=events.EventRevision();c.setUp();self.addCleanup(c.doCleanups); self.case=c;self.call=c.request;self.client=c.client
        def add(eid,key,state,attrs,labels=None,platform=None):
            item=c.add_member(eid,key,state,attrs,labels=labels)
            self.client.home['entities'][-1].update(platform=platform or eid.split('.')[0],unique_id='fixture-'+key)
            return item
        self.k=add('light.kelvin','b','off',K.copy());self.r=add('light.rgbw','c','on',R.copy())
        self.bad=add('light.group','d','on',{**K,'entity_id':['light.kelvin','light.rgbw']},platform='group')
        self.missing=add('light.no_range','e','on',dict(supported_color_modes=['color_temp'],color_mode='color_temp',color_temp_kelvin=3000,brightness=100))
        self.outside=add('light.foreign','f','on',K.copy(),labels=['unrelated'])
        h=self.client.home
        h['labels'] += [dict(label_id='pilotsuite_wetterreferenz',name='PilotSuite Wetterreferenz'),dict(label_id='pilotsuite_absicht_arbeit',name='PilotSuite Absicht Arbeit'),dict(label_id='pilotsuite_atmosphare_regen',name='PilotSuite Atmosphäre Regen')]
        self.weather=add('weather.source','9','rainy',{},labels=['pilotsuite_wetterreferenz'])
        self.weather['last_updated']=datetime.now(timezone.utc).isoformat()
        self.scene=add('scene.work','8','2026-01-01T10:00:00Z',{'entity_id':['light.kelvin','light.rgbw']},labels=['Flur','pilotsuite_absicht_arbeit'],platform='homeassistant')
        add('scene.excess','7','2026-01-01T10:00:00Z',{'entity_id':['light.kelvin','light.group']},labels=['Flur','pilotsuite_atmosphare_regen'],platform='homeassistant')
        self.addCleanup(lambda:self.assertEqual(self.client.writes,[]))
        self.snap=self.call('/snapshot')
    def by_state(self,eid,snap=None):
        return next(r for r in (snap or self.snap)['rows']['states'] if r['entity_id']==eid)
    def test_exact_native_capabilities_off_and_rgbw_on(self):
        self.assertEqual(self.by_state('light.kelvin')['attributes']['color_info'],dict(modes=['color_temp'],kelvin=[3000,5000],effect_active=False))
        self.assertEqual(self.by_state('light.rgbw')['attributes']['color_info']['current'],dict(mode='rgbw',value=[1,2,3,4]))
        for eid in ['light.group','light.no_range']:
            self.assertNotIn('color_info',self.by_state(eid)['attributes'])
        self.assertNotIn('light.foreign',str(self.snap));self.assertNotIn('fixture-',str(self.snap));self.assertNotIn('weather.source',{r['entity_id'] for r in self.snap['rows']['entities']})
        self.assertEqual(self.snap['rows']['house_weather']['condition'],'rainy')
        self.assertNotIn('weather.source',{k[-1] for k in self.case.app.layouts['1'*32].members})
        self.assertFalse(any(c['type']=='call_service' for c in self.client.commands))
    def test_changed_color_without_brightness_updates_exact_report_and_off_withdraws(self):
        cursor=self.snap['events']['signal'];self.case.change(self.r,'2026-01-01T09:00:01Z','on',**{**R,'rgbw_color':[20,30,40,50]})
        reply=self.call('/events',{'ref':self.snap['layout_ref'],'after':cursor})
        r,=reply['readings'];self.assertEqual(r['attributes']['color_info']['current']['value'],[20,30,40,50]);self.assertEqual(r['attributes']['brightness'],100)
        self.case.change(self.r,'2026-01-01T09:00:02Z','off',**R)
        r,=self.call('/events',{'ref':self.snap['layout_ref'],'after':reply['events']['signal']})['readings']
        self.assertNotIn('current',r['attributes']['color_info']);self.assertNotIn('brightness',r['attributes'])
    def test_uncertain_sources_and_effect_are_not_current_colors(self):
        for attrs in [dict(K,restored=True),dict(K,entity_id=['light.peer']),dict(K,min_color_temp_kelvin=0),dict(R,rgbw_color=[256,0,0,0])]:
            color=ha.light_color_fields('on',attrs)
            self.assertTrue(color is None or 'current' not in color)
        self.assertEqual(ha.light_color_fields('on',dict(R,effect='rainbow')),dict(modes=['rgbw'],effect_active=True))
        for state in ['unavailable','unknown']:
            self.assertIsNone(ha.light_color_fields(state,K))
        self.weather['state']='unknown';self.assertNotIn('house_weather',self.call('/snapshot')['rows'])
        self.weather['state']='rainy'
        self.client.home['entities'][-1]['labels'].append('pilotsuite_wetterreferenz')
        self.assertNotIn('house_weather',self.call('/snapshot')['rows'])
