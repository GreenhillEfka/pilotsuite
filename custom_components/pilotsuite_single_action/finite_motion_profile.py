"""Route evidence variant of the existing finite-learning lifecycle."""
from dataclasses import dataclass
from datetime import datetime
import re
from .brain_motion_proposals import SCHEMA

_ID=re.compile(r'binary_sensor\.[a-z0-9_]{1,128}\Z')

@dataclass(frozen=True)
class RouteScope:
    actor:str
    session:str
    revision:str
    anchor:str
    peer:str
    sensors:tuple

    @property
    def target(self):return (self.anchor,self.peer)

def valid_review(review,pair):
    if not isinstance(review,dict) or review.get('schema')!=SCHEMA:return False
    if review.get('status')=='repetition_insufficient':
        return set(review)=={'schema','status','proposals'} and review['proposals']==[]
    if (set(review)!={'schema','status','proposals','observed_minutes','max_gap_seconds'} or
        review['status']!='reconciled_observation' or type(review['observed_minutes']) is not int or
        not 5<=review['observed_minutes']<=15 or review['max_gap_seconds']!=45 or
        type(review['proposals']) is not list or len(review['proposals'])!=2):return False
    rows=review['proposals']
    for row in rows:
        if (type(row) is not dict or set(row)!={'from','to','observed_follows','counterexamples','censored','distinct_minute_bins','next_analysis'}
             or row['next_analysis']!='review_existing_zone_rules'
             or any(type(row[k]) is not int or not 0<=row[k]<=2048 for k in ('observed_follows','counterexamples','censored','distinct_minute_bins'))
             or row['observed_follows']<3 or not 2<=row['distinct_minute_bins']<=min(row['observed_follows'],review['observed_minutes']+1)):
            return False
    return {(r['from'],r['to']) for r in rows}=={tuple(pair),tuple(reversed(pair))}

def empty(scope):
    return {'kind':'route','enrolled':True,'pair':list(scope.target),'windows':0,'last_end':None,'blocked':True,'review':None}

def valid(profile):
    try:
        if (set(profile)!={'kind','enrolled','pair','windows','last_end','blocked','review'} or profile['kind']!='route'
            or type(profile['enrolled']) is not bool or type(profile['blocked']) is not bool
            or type(profile['pair']) is not list or len(profile['pair'])!=2 or len(set(profile['pair']))!=2
            or any(not isinstance(k,str) or not _ID.fullmatch(k) for k in profile['pair'])
            or type(profile['windows']) is not int or not 0<=profile['windows']<=64):return False
        if not profile['windows']:return profile['last_end'] is None and profile['review'] is None and profile['blocked']
        return datetime.fromisoformat(profile['last_end']).utcoffset() is not None and valid_review(profile['review'],profile['pair'])
    except (ValueError,TypeError,AttributeError):return False

def add(profile,scope,report,started,ended):
    if (not valid(profile) or not profile['enrolled'] or profile['pair']!=list(scope.target) or
        profile['windows']>=64 or not valid_review(report,scope.target) or
        started.utcoffset() is None or ended.utcoffset() is None or not 300<=(ended-started).total_seconds()<=900 or
        profile['last_end'] is not None and started<datetime.fromisoformat(profile['last_end'])):return None
    return {**profile,'windows':profile['windows']+1,'last_end':ended.isoformat(),'blocked':False,'review':report}
