"""Public response-only projection of the native observed gap comparison."""
from datetime import datetime,timedelta


def project_observed_comparison(reply,request):
    """No configurational metadata, raw rows, quality scores or causal claims."""
    try:
        if type(reply) is not dict or set(reply)!={'anchor','rule','helper','path','baseline','candidate','replay','observed_return_gaps'}:
            return None
        if any(reply[key]!=value for key,value in request.items()):return None
        if reply['replay']!={'counts':{},'eligible':0,'sufficient_coverage':False}:return None
        obs=reply['observed_return_gaps'];baseline=reply['baseline'];candidate=request['candidate']
        if type(baseline) is not int or type(candidate) is not int:return None
        fields={'schema','source','start','end','observed','gaps','initial_sample','baseline','grid','variants','selected'}
        if (type(obs) is not dict or set(obs)!=fields or obs['schema']!='pilotsuite/afterrun-observed-gaps/1'
                or obs['source']!='ha_recorder' or obs['baseline']!=baseline or type(obs['initial_sample']) is not bool):return None
        start,end=(datetime.fromisoformat(obs[key]) for key in ('start','end'))
        if start.utcoffset() is None or end.utcoffset() is None or end-start!=timedelta(hours=2):return None
        observed,gaps=obs['observed'],obs['gaps']
        if any(type(n) is not int or not 0<=n<=1500 for n in (observed,gaps)):return None
        grid=obs['grid']
        if type(grid) is not list or len(grid)!=3 or any(type(n) is not int or not 0<=n<=999999 for n in grid):return None
        lo,hi,step=grid
        if not lo<hi or not 0<step<=hi-lo:return None
        def eligible(n):return max(5,lo)<=n<=min(30,hi) and (n-lo)%step==0
        if not eligible(baseline) or not eligible(candidate):return None
        def checked(row,minutes,offset=None):
            keys={'minutes','eligible','covered'}|({'offset'} if offset is not None else set())
            if (type(row) is not dict or set(row)!=keys or type(row['minutes']) is not int or row['minutes']!=minutes
                or type(row['eligible']) is not bool or row['eligible']!=eligible(minutes)
                or offset is not None and (type(row['offset']) is not int or row['offset']!=offset)):raise ValueError
            covered=row['covered']
            if row['eligible'] and observed:
                if type(covered) is not int or not 0<=covered<=observed:raise ValueError
            elif covered is not None:raise ValueError
            return dict(row)
        variants=obs['variants']
        if type(variants) is not list or len(variants)!=5:return None
        variants=[checked(row,baseline+offset,offset) for offset,row in zip(range(-2,3),variants,strict=True)]
        selected=checked(obs['selected'],candidate)
        known={}
        for row in [*variants,selected]:
            if row['covered'] is None:continue
            if row['minutes'] in known and known[row['minutes']]!=row['covered']:return None
            known[row['minutes']]=row['covered']
        values=[known[key] for key in sorted(known)]
        if values!=sorted(values):return None
        return {'status':'observed','observation_hours':2,'coverage_confirmed':False,'origin':'unknown','source':'ha_recorder',
            'baseline':baseline,'candidate':candidate,'observed_return_gaps':observed,'known_gaps':gaps,
            'initial_sample':obs['initial_sample'],'grid':grid[:], 'variants':variants,'selected':selected}
    except (ValueError,TypeError,KeyError,AttributeError,OverflowError):return None
