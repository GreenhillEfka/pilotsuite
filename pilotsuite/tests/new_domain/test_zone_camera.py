"""The isolated camera specimen is entirely in memory. No real camera access."""
import unittest
from unittest.mock import patch, MagicMock

try:
    from . import test_app_access as fixture
except ImportError:
    import test_app_access as fixture

EID = 'camera.demo'
MASTER = '/api/hls/'+'a'*64+'/master_playlist.m3u8'


class Camera(unittest.TestCase):
    def setUp(self):
        self.case = fixture.AppAccess()
        self.case.setUp()
        self.addCleanup(self.case.doCleanups)
        self.call = self.case.request
        self.addCleanup(lambda: self.assertEqual(self.case.client.writes, []))
        self.entity = dict(entity_id=EID, id='d'*32, platform='demo', unique_id='one',
            labels=['Flur'],disabled_by=None,hidden_by=None)
        self.attrs = dict(supported_features=2)
        self.case.client.home['entities'].append(self.entity)
        self.case.client.home['states'].append(dict(entity_id=EID,state='idle',attributes=self.attrs))
        data = self.call('/snapshot')
        self.assertEqual(data['status'],'supplied')
        self.row = dict(ref=data['layout_ref'], zone_id='ha-zone-'+'1'*32, label_id='Flur',
                        member_id='registry:'+'d'*32, entity_id=EID)
        self.read = MagicMock()
        self.streams = []
        self.read.return_value = b'\xff\xd8\xffx\xff\xd9'
        self.mime = 'image/jpeg'
        self.reply = MASTER
        self.connection = MagicMock()
        self.connection.getresponse.return_value.status = 200
        self.connection.getresponse.return_value.read = self.read
        self.connection.getresponse.return_value.getheader.side_effect = lambda name,*args:self.mime
        self.enterContext(patch('ha_camera.HTTPConnection', return_value=self.connection))
        link = fixture.gateway.Link
        ask = link.ask
        def camera(sock, kind, **kw):
            if kind=='camera/stream':
                self.streams.append(kw)
                return dict(url=self.reply)
            return ask(sock, kind, **kw)
        self.enterContext(patch.object(link, 'ask', camera))

    def test_explicit_still_only(self):
        self.assertFalse(self.connection.request.called)
        r=self.call('/camera-still', self.row)
        self.assertEqual((r['status'],r['entity_id'],r['type']),('still', EID, self.mime))
        self.assertNotIn('captured',r)
        self.assertEqual(self.connection.request.call_args.args[:2],('GET','/core/api/camera_proxy/'+EID))
        self.assertFalse(self.streams)

    def test_only_exact_selected_live(self):
        for req in (dict(self.row,entity_id='camera.another'),dict(self.row,ref='stale'),
                    dict(self.row,zone_id='wrong'),dict(self.row,url='unrelated')):
            self.assertNotEqual(self.call('/camera-live',req)['status'],'live')
        self.assertFalse(self.streams)
        r=self.call('/camera-live',self.row)
        self.assertEqual((r['status'],r['path']),('live',MASTER))
        self.assertEqual(self.streams,[dict(entity_id=EID,format='hls')])
        self.assertFalse(self.connection.request.called)

    def test_unavailable_or_uncertain_never_starts(self):
        self.attrs['supported_features']=0
        self.assertNotEqual(self.call('/camera-live',self.row)['status'],'live')
        self.attrs['supported_features']=2
        self.attrs['restored']=True
        self.assertNotEqual(self.call('/camera-live',self.row)['status'],'live')
        self.assertNotEqual(self.call('/camera-still',self.row)['status'],'still')
        self.assertFalse(self.streams or self.connection.request.called)

    def test_late_reassignment_drops_image(self):
        def changed(limit):
            self.entity['labels']=[]
            return self.read.return_value
        self.read.side_effect=changed
        self.assertEqual(self.call('/camera-still',self.row)['status'],'selection_expired')
        self.read.assert_called_once()

    def test_media_rejections(self):
        for self.reply in ('https://other.invalid/demo',MASTER+'?other','//other.invalid/'+MASTER):
            self.assertNotEqual(self.call('/camera-live',self.row)['status'],'live')
        for self.mime,body in [('text/html',b'<html>'),('image/png',b'wrong'),
                              ('image/jpeg',b'\xff\xd8\xff'+b'0'*(2097152)+b'\xff\xd9')]:
            self.read.return_value=body
            self.assertNotEqual(self.call('/camera-still',self.row)['status'],'still')
