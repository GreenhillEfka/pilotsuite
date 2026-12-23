"""Public HA image action boundary with one inert image provider.

Actual pinned Core/service/media upload, no external requests, no PilotSuite
image capability, provider secrets, remote access, or household data. The
disposable image provider is merely a fixture and cannot be enrolled by PilotSuite.
"""
import asyncio
from io import BytesIO
from PIL import Image,PngImagePlugin
from importlib.metadata import version
from pathlib import Path
from types import SimpleNamespace
import tempfile
from unittest.mock import patch
from urllib.parse import urlsplit

from homeassistant import setup
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.components.ai_task import AITaskEntity,AITaskEntityFeature,GenImageTaskResult,async_generate_image
from homeassistant.components.ai_task.const import DATA_COMPONENT,DATA_PREFERENCES,DATA_MEDIA_SOURCE
from homeassistant.components.media_source import MediaSourceItem
from homeassistant.components.network import network
from homeassistant.core import Context
from homeassistant.exceptions import Unauthorized,HomeAssistantError
from homeassistant.helpers.chat_session import async_get_chat_session
from test_native_workspace_install_core import DOMAIN,ROOT,boot,no_adapters
import shutil

def fixture_png(size=(1,1),*,metadata=False):
    buffer=BytesIO();image=Image.new('RGB',size,(1,2,3))
    info=PngImagePlugin.PngInfo()
    if metadata:info.add_text('fixture','private test metadata')
    image.save(buffer,format='PNG',pnginfo=info);image.close()
    return buffer.getvalue()

PNG=fixture_png()


class FixtureImage(AITaskEntity):
    _attr_name="Fixture Image"
    _attr_unique_id="fixture-image"
    _attr_supported_features=AITaskEntityFeature.GENERATE_IMAGE
    async def _async_generate_image(self,task,chat_log):
        from custom_components.pilotsuite_single_action.native_ai_image_projection import project_image,native_image_result
        from custom_components.pilotsuite_single_action.native_ai_task_contract import TaskUnavailable
        try:
            instructions=project_image(task,chat_log)
            self.calls.append((instructions,task.attachments,chat_log.conversation_id,tuple(type(row).__name__ for row in chat_log.content)))
            return await native_image_result(self.hass,chat_log,self.raw,expected_model='fixture-only',
                supplied_model=self.model,current=lambda:self.current)
        except TaskUnavailable:raise HomeAssistantError('image unavailable') from None

async def run():
    runtime=version("homeassistant")
    assert runtime in ("2026.12.2","2026.12.3")
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix="ps-image-api-boundary-") as directory:
        shutil.copytree(ROOT/"custom_components"/DOMAIN,Path(directory)/"custom_components"/DOMAIN,
            ignore=shutil.ignore_patterns("__pycache__","*.pyc"))
        # Bind the disposable media root before Core startup. The AI Task
        # LocalSource is a singleton that may already be loaded by frontend/config.
        media=Path(directory,"fixture-media");media.mkdir()
        hass=await boot(directory,media_dirs={"local":str(media)})
        try:
            assert await setup.async_setup_component(hass,"ai_task",{})
            provider=FixtureImage();provider.calls=[];provider.raw=fixture_png(metadata=True);provider.model="fixture-only";provider.current=True
            component=hass.data[DATA_COMPONENT]
            await component.async_add_entities([provider])
            await hass.async_block_till_done()
            assert provider.entity_id and provider.supported_features==AITaskEntityFeature.GENERATE_IMAGE
            prefs=hass.data[DATA_PREFERENCES].as_dict()
            assert not prefs["gen_image_entity_id"]
            user=await hass.auth.async_create_user("Fixture administrator",group_ids=[GROUP_ID_ADMIN])
            context=Context(user_id=user.id)
            # Explicitly requesting the active ID reuses the same session
            # for the same owner. Omitting the ID instead starts a distinct
            # conversation, including inside the public image operation.
            other=await hass.auth.async_create_user("Other fixture administrator",group_ids=[GROUP_ID_ADMIN])
            with async_get_chat_session(hass,context=context) as outer:
                outer_id=outer.conversation_id
                with async_get_chat_session(hass,conversation_id=outer_id,context=context) as same:
                    assert same is outer and same.user_id==user.id
                with async_get_chat_session(hass,context=context) as fresh:
                    assert fresh is not outer and fresh.conversation_id!=outer_id and fresh.user_id==user.id
                try:
                    with async_get_chat_session(hass,conversation_id=outer_id,context=Context(user_id=other.id)):
                        raise AssertionError("foreign conversation owner accepted")
                except Unauthorized:
                    pass
                with patch("aiohttp.ClientSession.post",side_effect=AssertionError("unexpected outbound call")):
                    answer=await async_generate_image(hass,entity_id=provider.entity_id,
                        task_name="Fixture image",instructions="Synthetic geometric shape",context=context)
                assert len(provider.calls)==1 and provider.calls[0][:2]==("Synthetic geometric shape",None)
                assert provider.calls[0][2]==answer["conversation_id"]!=outer_id
                assert "image_data" not in answer and answer["mime_type"]=="image/png"
                assert answer["media_source_id"].startswith("media-source://ai_task/image/")
                assert isinstance(answer["url"],str) and answer["url"].startswith("/") and "authSig=" in answer["url"]
                assert answer["width"]==answer["height"]==1 and answer["model"]=="fixture-only"
                # Resolve the returned exact media identifier through the
                # loaded Core media source; do not guess a storage filename.
                source=hass.data[DATA_MEDIA_SOURCE]
                item=MediaSourceItem.from_uri(hass,answer["media_source_id"],None)
                resolved=await source.async_resolve_media(item)
                assert resolved.mime_type=="image/png" and resolved.path is not None,resolved
                root=Path(source.media_dirs["image"]).resolve()
                assert root==media.resolve()/"ai_task"/"image",root
                path=Path(resolved.path).resolve()
                assert path.parent==root and path.suffix==".png",path
                assert urlsplit(answer["url"]).path==urlsplit(resolved.url).path
                files=await hass.async_add_executor_job(lambda:list(root.iterdir()))
                assert [entry.resolve() for entry in files]==[path],files
                assert await hass.async_add_executor_job(path.read_bytes)==PNG
                # The actual service must reject malformed output/mismatched model
                # before its media storage step. No new file or raw result.
                reader=await hass.auth.async_create_user('Fixture reader',group_ids=[GROUP_ID_READ_ONLY])
                args={'entity_id':provider.entity_id,'task_name':'Denied fixture','instructions':'Synthetic image'}
                with patch('aiohttp.ClientSession.post',side_effect=AssertionError('unexpected outbound call')):
                    before=len(provider.calls)
                    try:await hass.services.async_call('ai_task','generate_image',args,blocking=True,return_response=True,context=Context(user_id=reader.id))
                    except HomeAssistantError:pass
                    else:raise AssertionError('read-only caller accepted')
                    assert len(provider.calls)==before
                    for raw,model,current in ((b'not png','fixture-only',True),(PNG[:-12],'fixture-only',True),
                            (fixture_png((1025,1)),'fixture-only',True),(PNG,'wrong-model',True),(PNG,'fixture-only',False)):
                        provider.raw=raw;provider.model=model;provider.current=current
                        try:await hass.services.async_call('ai_task','generate_image',args,blocking=True,return_response=True,context=context)
                        except HomeAssistantError:pass
                        else:raise AssertionError('unsafe image result accepted')
                    assert await hass.async_add_executor_job(lambda:list(root.iterdir()))==files
                    # Real service route, with the same strict projection.
                    provider.raw=fixture_png(metadata=True);provider.model='fixture-only';provider.current=True
                    service=await hass.services.async_call('ai_task','generate_image',args|{'task_name':'Second fixture'},blocking=True,return_response=True,context=context)
                    assert service['mime_type']=='image/png' and service['width']==service['height']==1
                    assert 'image_data' not in service and service['media_source_id']!=answer['media_source_id']
                    second=await source.async_resolve_media(MediaSourceItem.from_uri(hass,service['media_source_id'],None))
                    assert Path(second.path).resolve().parent==root
                    assert await hass.async_add_executor_job(Path(second.path).read_bytes)==PNG
                    assert len(await hass.async_add_executor_job(lambda:list(root.iterdir())))==2
            assert hass.data[DATA_PREFERENCES].as_dict()==prefs
            # No capability falsely registered by PilotSuite. HA's entity
            # metaclass exposes _attr_supported_features as a descriptor on
            # the class; check the public property of actual instances.
            from custom_components.pilotsuite_single_action import ai_data_inference_entry as data_entry, ai_decision_inference_entry as decision_entry
            from custom_components.pilotsuite_single_action.ai_task import PilotSuiteDataTask,PilotSuiteDecisionTask
            from custom_components.pilotsuite_single_action.ai_local_task_runtime import public_local_tasks
            assert data_entry.PLATFORM_READY is False and decision_entry.PLATFORM_READY is False
            assert not hass.config_entries.async_entries(DOMAIN)
            assert data_entry.DATA_KEY not in hass.data and decision_entry.DATA_KEY not in hass.data
            assert public_local_tasks(hass,user)==[{'capability':'generate_data','status':'not_enabled'},
                {'capability':'generate_image','status':'provider_missing'},
                {'capability':'evaluate','status':'not_enabled'}]
            inactive=SimpleNamespace(current=lambda **_:False)
            for cls,feature in ((PilotSuiteDataTask,AITaskEntityFeature.GENERATE_DATA),
                                (PilotSuiteDecisionTask,AITaskEntityFeature.EVALUATE)):
                entity=cls(inactive)
                assert entity.available is False and entity.supported_features==feature
                assert not (entity.supported_features&AITaskEntityFeature.GENERATE_IMAGE)
                assert not any(isinstance(loaded,cls) for loaded in component.entities)
        finally:await hass.async_stop()
    print(f"PASS pinned Core {runtime}: actual public image API stores media and returns signed result, no raw bytes; explicit same-ID session reuse, implicit fresh session, different owner denied, no PilotSuite image entity")

if __name__=="__main__":asyncio.run(asyncio.wait_for(run(),60))
