"""Staged native AI Task platform for explicit, global local inference only."""
from homeassistant.components.ai_task import (AITaskEntity,AITaskEntityFeature,GenDataTask,GenDataTaskResult,
    EvaluationTask,EvaluationTaskResult,NoulAnswer,ChoiceAnswer,ScoreAnswer)
from homeassistant.components.conversation import ChatLog,SystemContent,UserContent
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.selector import BooleanSelector,TextSelector
import probatio

from . import ai_data_inference_entry as enrollment,ai_decision_inference_entry as decision_enrollment
from .ai_data_inference import generate_local_data
from .ai_decision_inference import project_decision,evaluate_local
from .native_ai_task_contract import DataTask,Field,TaskUnavailable,_valid_request
from .native_ai_task_projection import strict_fields
from .native_ai_data_authority import capture_data_authority


def project(task,chat_log):
    """Only a fresh task's explicit text, and exact closed primitive fields."""
    try:
        if (type(task) is not GenDataTask or type(chat_log) is not ChatLog or task.attachments
                or task.llm_api is not None or chat_log.llm_api is not None
                or len(chat_log.content)!=2 or type(chat_log.content[0]) is not SystemContent
                or type(chat_log.content[1]) is not UserContent
                or chat_log.content[1].content!=task.instructions or chat_log.content[1].attachments):raise ValueError
        fields=None
        if task.structure is not None:
            schema=task.structure
            if type(schema) is not probatio.Schema or schema.extra!=probatio.PREVENT_EXTRA or type(schema.schema) is not dict:
                raise ValueError
            # Inspect the underlying validators before generating the JSON
            # schema, so unsupported constraints/defaults cannot disappear.
            raw=[];primitive={}
            for key,validator in schema.schema.items():
                if (type(key) is not probatio.Required or type(key.schema) is not str
                        or key.default is not probatio.UNDEFINED or key.description is not None):
                    raise ValueError
                # HA's public generate_data service yields selector objects,
                # not Python primitive types. Admit only exact scalar defaults;
                # never invoke a selector's coercion or drop constraints.
                if validator is str or type(validator) is TextSelector and validator.config=={'multiline':False,'multiple':False}:
                    kind='string';primitive[key]=str
                elif validator is bool or type(validator) is BooleanSelector and validator.config=={}:
                    kind='boolean';primitive[key]=bool
                else:raise ValueError
                raw.append(Field(key.schema,kind))
            fields=tuple(raw)
            converted=strict_fields(probatio.to_openapi(probatio.Schema(primitive,extra=probatio.PREVENT_EXTRA),openapi_version='3.1.0'))
            if set(fields)!=set(converted) or len(fields)!=len(converted):raise ValueError
        result=DataTask(task.instructions,fields)
        if not _valid_request(result):raise ValueError
        return result
    except Exception:
        raise TaskUnavailable('task unavailable') from None


class _PilotSuiteLocalTask(AITaskEntity):
    """Native entity lifecycle shared; each subclass advertises one capability."""
    def __init__(self,runtime):self.runtime=runtime

    @property
    def available(self):return self.runtime.current(loading=True)

    async def async_added_to_hass(self):
        await super().async_added_to_hass();self.runtime.attached=True

    async def async_will_remove_from_hass(self):
        self.runtime.attached=False
        await super().async_will_remove_from_hass()

class PilotSuiteDataTask(_PilotSuiteLocalTask):
    _attr_name="PilotSuite Local Data"
    _attr_unique_id=enrollment.UNIQUE_ID
    _attr_supported_features=AITaskEntityFeature.GENERATE_DATA

    async def _async_generate_data(self,task,chat_log):
        # Core checks explicit selection before default resolution. Recheck
        # the genuine task-local human actor independently; this staged hook
        # still cannot attest explicit selection and remains disabled.
        runtime=self.runtime
        if not runtime.current() or runtime.busy:raise HomeAssistantError('PilotSuite local data task unavailable')
        runtime.busy=True
        try:
            value=project(task,chat_log)
            authority=await capture_data_authority(self,chat_log)
            if authority is None or not await authority.fresh():raise TaskUnavailable('task unavailable')
            data=await generate_local_data(runtime.profile,value,current=authority.current)
            if not await authority.fresh():raise TaskUnavailable('task unavailable')
            return GenDataTaskResult(conversation_id=chat_log.conversation_id,data=data)
        except TaskUnavailable:
            raise HomeAssistantError('PilotSuite local data task unavailable') from None
        finally:runtime.busy=False


class PilotSuiteDecisionTask(_PilotSuiteLocalTask):
    _attr_name="PilotSuite Local Decisions"
    _attr_unique_id=decision_enrollment.UNIQUE_ID
    _attr_supported_features=AITaskEntityFeature.EVALUATE

    async def _async_evaluate(self,task):
        # The global opt-in is the enrollment boundary. Core handles caller
        # permissions; the evaluation hook receives no invocation-local actor.
        runtime=self.runtime
        if not runtime.current() or runtime.busy:raise HomeAssistantError('PilotSuite local decision task unavailable')
        runtime.busy=True
        try:
            if type(task) is not EvaluationTask:raise TaskUnavailable('decision unavailable')
            value=project_decision(task.questions,task.state,task.attachments)
            data=await evaluate_local(runtime.profile,value,current=runtime.current)
            if not runtime.current():raise TaskUnavailable('decision unavailable')
            answers={}
            for id,row in data.items():
                kind=row['type']
                if kind=='noul':answers[id]=NoulAnswer(noul=row['noul'])
                elif kind=='choice':answers[id]=ChoiceAnswer(choice=row['choice'],probabilities=row['probabilities'])
                elif kind=='score':answers[id]=ScoreAnswer(score=row['score'],probabilities=row['probabilities'])
                else:raise TaskUnavailable('decision unavailable')
            return EvaluationTaskResult(answers=answers)
        except TaskUnavailable:
            raise HomeAssistantError('PilotSuite local decision task unavailable') from None
        finally:runtime.busy=False


async def async_setup_entry(hass,entry,async_add_entities):
    kind=entry.unique_id
    if kind==enrollment.UNIQUE_ID:profile,factory=enrollment,PilotSuiteDataTask
    elif kind==decision_enrollment.UNIQUE_ID:profile,factory=decision_enrollment,PilotSuiteDecisionTask
    else:raise RuntimeError('PilotSuite local AI Task not enrolled')
    runtime=hass.data.get(profile.DATA_KEY)
    if profile.PLATFORM_READY is not True or runtime is None or runtime.entry is not entry or not profile.valid_entry(entry):
        raise RuntimeError('PilotSuite local AI Task not enrolled')
    async_add_entities([factory(runtime)])
