#!/usr/bin/env python3
"""Synthetic tiny PNG custody canaries; never screenshot or runner acceptance."""
import dataclasses, hashlib, os, struct, tempfile, unittest, zlib
from pathlib import Path
import contract, ordinary_context
import ordinary_screenshot_custody as s

def chunk(kind,data):return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff)
def png(w=2,h=2):
    hdr=struct.pack('>IIBBBBB',w,h,8,2,0,0,0);rows=(b'\0'+b'\x11\x22\x33'*w)*h
    return s.PNG+chunk(b'IHDR',hdr)+chunk(b'IDAT',zlib.compress(rows))+chunk(b'IEND',b'')

class TinySyntheticCustody(unittest.TestCase):
    def setUp(self):
        self.semantic=contract.load();self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name).resolve();self.work=self.root/'workspace';self.work.mkdir();self.collect=self.root/'collector';self.collect.mkdir(mode=0o700)
    def tearDown(self):self.temp.cleanup()
    def specimen(self,index=1):return s.describe(self.semantic,s.IDS[index])
    def fresh(self,index=1):return s._fresh_output(self.specimen(index),'inert-canary-receipt',self.work,self.collect)
    def fill(self,b):
        for name in b.names:(Path(b.path)/name).write_bytes(png())
    def rejects(self,fn):
        with self.assertRaises((ValueError,OSError)):fn()
    def test_exact_five_original_descriptors_and_25_disjoint_output_names(self):
        allrows=ordinary_context.describe_all(self.semantic);seen=[]
        self.assertEqual(len(allrows),210)
        self.assertEqual({key for key,row in allrows.items() if s.OUT_ENV in row['envSet']},set(s.IDS))
        for ident,n in zip(s.IDS,s.COUNTS,strict=True):
            spec=s.describe(self.semantic,ident);self.assertEqual(spec['occurrence'],allrows[ident]);self.assertEqual(len(spec['expectedNames']),n);self.assertEqual(spec['occurrence']['envSet'],{s.OUT_ENV:'ui-review'});seen.extend(spec['expectedNames']);self.assertFalse(spec['normalGateAuthorized'])
        self.assertEqual(len(seen),len(set(seen)) if len(seen)==25 else -1)
        self.rejects(lambda:s.describe(self.semantic,'browser:ordinary-11:005'))
    def test_output_overlay_only_original_selector_and_fresh_owned_root(self):
        b=self.fresh();self.assertEqual(s.output_environment(b,{s.OUT_ENV:'ui-review','OTHER':'inert'}),{s.OUT_ENV:b.path});self.assertTrue(Path(b.path).parent==self.collect and not Path(b.path).is_relative_to(self.work));self.assertNotEqual(b.path,self.fresh().path)
        for k in s.FORBIDDEN_SELECTORS:self.rejects(lambda:s.output_environment(b,{k:''}))
        self.rejects(lambda:s.output_environment(b,{s.OUT_ENV:'/foreign/path'}))
        self.rejects(lambda:s._fresh_output(self.specimen(),'x',self.work,self.work))
        nested=self.work/'nested';nested.mkdir(mode=0o700);self.rejects(lambda:s._fresh_output(self.specimen(),'x',self.work,nested))
        alias=self.root/'alias';alias.symlink_to(self.collect,target_is_directory=True);self.rejects(lambda:s._fresh_output(self.specimen(),'x',self.work,alias))
        self.fill(b);self.rejects(lambda:s.output_environment(b,{}))
    def test_exact_small_valid_png_records_per_each_existing_name(self):
        expected={'bytes':len(png()),'width':2,'height':2,'sha256':hashlib.sha256(png()).hexdigest()}
        for i in range(len(s.IDS)):
            b=self.fresh(i);self.fill(b);self.assertEqual(s._read_complete(b),dict.fromkeys(b.names,expected))
    def test_no_partial_extra_link_nested_or_hardlink_inventory(self):
        b=self.fresh();self.rejects(lambda:s._read_complete(b));self.fill(b);d=Path(b.path);f=d/b.names[0]
        (d/'unexpected.png').write_bytes(png());self.rejects(lambda:s._read_complete(b));(d/'unexpected.png').unlink()
        f.unlink();f.mkdir();self.rejects(lambda:s._read_complete(b));f.rmdir()
        external=self.root/'external.png';external.write_bytes(png());f.symlink_to(external);self.rejects(lambda:s._read_complete(b));f.unlink();os.link(external,f);self.rejects(lambda:s._read_complete(b));f.unlink();f.write_bytes(png())
        self.assertEqual(set(s._read_complete(b)),set(b.names))
    def test_moved_directory_inode_wrong_binding_and_ambient_reuse_denied(self):
        b=self.fresh();self.fill(b);old=Path(b.path);moved=old.with_name(old.name+'-old');old.rename(moved);old.mkdir(mode=0o700)
        for n in b.names:(old/n).write_bytes(png())
        self.rejects(lambda:s._read_complete(b));self.rejects(lambda:s.output_environment(b,{}))
        good=self.fresh();self.fill(good);self.rejects(lambda:s._read_complete(dataclasses.replace(good,names=('wrong.png',))))
        self.rejects(lambda:s._read_complete(dataclasses.replace(good,_token=object())))
    def test_real_png_framing_crc_compressed_raster_and_bounds(self):
        raw=png();self.assertEqual(s.png_record(raw)['width'],2)
        header=chunk(b'IHDR',struct.pack('>IIBBBBB',2,2,8,2,0,0,0))
        for invalid in (b'',raw[:8],raw[:-1],raw+b'foreign',raw[:30]+bytes([raw[30]^1])+raw[31:],s.PNG+header+chunk(b'IDAT',b'uncompressed')+chunk(b'IEND',b''),s.PNG+header+chunk(b'IDAT',zlib.compress(b'\0'*3))+chunk(b'IEND',b''),s.PNG+header+chunk(b'IDAT',zlib.compress(b'\x05'+b'\0'*13))+chunk(b'IEND',b''),s.PNG+header+chunk(b'tEXt',b'foreign')+chunk(b'IDAT',zlib.compress(b'\0'*14))+chunk(b'IEND',b''),s.PNG+chunk(b'IHDR',struct.pack('>IIBBBBB',32768,32768,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(b'a'))+chunk(b'IEND',b'')):
            self.rejects(lambda:s.png_record(invalid))
    def test_narrow_chromium_rgb_rgba_color_chunks_and_malformed_png_negative(self):
        # No actual browser output is generated here. These are tiny inert
        # byte constructions matching only the expected RGB/RGBA format.
        def form(depth,color,aux=(),after=(),pixels=None):
            hdr=chunk(b'IHDR',struct.pack('>IIBBBBB',2,2,depth,color,0,0,0))
            rows=pixels if pixels is not None else (b'\0'+b'\x11'*(2*(4 if color==6 else 3)))*2
            return s.PNG+hdr+b''.join(chunk(k,d) for k,d in aux)+chunk(b'IDAT',zlib.compress(rows))+b''.join(chunk(k,d) for k,d in after)+chunk(b'IEND',b'')
        colors=[(b'sRGB',b'\0'),(b'gAMA',struct.pack('>I',45455)),(b'cHRM',struct.pack('>8I',31270,32900,64000,33000,30000,60000,15000,6000)),(b'pHYs',struct.pack('>IIB',3779,3779,1))]
        for color in (2,6):self.assertEqual((s.png_record(form(8,color,colors))['width'],s.png_record(form(8,color))['height']),(2,2))
        # Previously accepted CRC-correct invalid examples from independent review.
        negatives=[form(8,6,[(b'tRNS',b'\0'*6)]),form(1,3,[(b'PLTE',b'\0'*9)],pixels=b'\0\x00'*2),form(8,0,[(b'PLTE',b'\0'*3)],pixels=b'\0\0\0'*2),form(8,2,[(b'sRGB',b'')])]
        negatives += [form(8,2,[(b'sRGB',b'\4')]),form(8,2,[(b'gAMA',b'\0'*4)]),form(8,2,[(b'gAMA',b'\0')]),form(8,2,[(b'cHRM',b'\0'*32)]),form(8,2,[(b'pHYs',struct.pack('>IIB',1,1,2))]),form(8,2,[(b'pHYs',b'\0'*9)]),form(8,2,[(b'sRGB',b'\0'),(b'sRGB',b'\1')]),form(8,2,after=[(b'sRGB',b'\0')]),form(8,2,[(b'sRGB',b'\0'),(b'gAMA',struct.pack('>I',50000))]),form(8,2,[(b'iCCP',b'unexpected')]),form(16,6)]
        for bad in negatives:self.rejects(lambda:s.png_record(bad))

    def test_public_prepare_never_accepts_unqualified_source_bound(self):
        self.rejects(lambda:s.prepare_output(self.semantic,{'group':{}},self.collect));self.rejects(lambda:s.prepare_output(self.semantic,{},self.collect))
        self.assertEqual(list(self.collect.iterdir()),[])

if __name__=='__main__':unittest.main()
